import { expect, test } from "vitest";
import type { Profile } from "../core/profile.ts";
import type { Project } from "../core/project.ts";
import { chooseProject, initQuestions } from "./choose.ts";
import { type Answer, ENTER, fakeUi } from "./fake-prompts.ts";
import type { Prompts } from "./prompts.ts";

const projects = ["app", "notes"].map(
  (id): Project => ({
    id,
    folder: `/code/${id}`,
    folderExists: true,
    dir: "",
    packages: [],
    settings: {},
  }),
);
const profile = (name: string): Profile => ({
  name,
  resources: [],
  packages: [],
  settings: {},
});

test("lists the projects with their folders", async () => {
  const { ui, asked } = fakeUi(["notes"]);
  const chosen = await chooseProject(projects, ui.prompts as Prompts);
  expect(chosen?.id).toBe("notes");
  expect(asked[0]?.choices).toEqual(["app    /code/app", "notes  /code/notes"]);
});

/** Asks a question of `rho init`. */
async function init(answers: Answer[]) {
  const { ui, asked, said } = fakeUi(answers);
  const questions = initQuestions(ui);
  if (!questions) throw new Error("There is nobody to ask.");
  return { questions, asked, said };
}

test("tells no profile apart from cancelling", async () => {
  const [a, b] = [profile("a"), profile("b")];
  const choose = async (answers: Answer[], current?: string) => {
    const { questions, asked } = await init(answers);
    return { chosen: await questions.profile([a, b], current), asked };
  };
  expect((await choose(["b"])).chosen).toBe(b);
  expect((await choose(["none"])).chosen).toBeUndefined();
  await expect(choose([])).rejects.toThrow("nothing changed");

  // It starts on the profile that was applied last.
  const { chosen, asked } = await choose([ENTER], "b");
  expect(chosen).toBe(b);
  expect(asked[0]?.choices).toEqual(["a", "b     (applied last)", "none"]);
});

test("asks how to apply a profile", async () => {
  const { questions, asked, said } = await init(["reset"]);
  expect(await questions.mode()).toBe("reset");
  expect(asked[0]?.choices?.[0]).toMatch(/^update {2}add the profile's/);
  expect(said[0]).toContain("project already");
  expect(await (await init([ENTER])).questions.mode()).toBe("update");
  await expect((await init([])).questions.mode()).rejects.toThrow(
    "nothing changed",
  );
});

test("init asks nothing without a terminal", () => {
  expect(initQuestions(fakeUi().ui)).toBeUndefined();
});
