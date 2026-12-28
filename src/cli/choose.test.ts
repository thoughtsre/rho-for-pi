import { PassThrough } from "node:stream";
import { expect, test } from "vitest";
import type { Project } from "../core/project.ts";
import {
  chooseMode,
  chooseProfile,
  chooseProject,
  confirm,
  type Terminal,
} from "./choose.ts";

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

async function choose(typed: string, { end = false } = {}) {
  const input = new PassThrough();
  const output = new PassThrough();
  let shown = "";
  output.on("data", (chunk) => {
    shown += chunk;
  });
  input.write(typed);
  if (end) input.end();
  const chosen = await chooseProject(projects, { input, output });
  return { id: chosen?.id, shown };
}

test("lists the projects and returns the chosen one", async () => {
  const { id, shown } = await choose("2\n");
  expect(id).toBe("notes");
  expect(shown).toContain("  1  app    /code/app\n  2  notes  /code/notes\n");
});

test("asks again until the number is on the list", async () => {
  const { id, shown } = await choose("0\n3\nx\n\n1\n");
  expect(id).toBe("app");
  expect(shown.split("Project (1-2): ")).toHaveLength(6);
});

test("chooses nothing if the input ends", async () => {
  expect((await choose("", { end: true })).id).toBeUndefined();
  expect((await choose("9\n9\n", { end: true })).id).toBeUndefined();
});

async function answer<T>(typed: string, ask: (terminal: Terminal) => T) {
  const input = new PassThrough();
  input.end(typed);
  return ask({ input, output: new PassThrough() });
}

test("only yes means yes", async () => {
  const sure = (typed: string) => answer(typed, (t) => confirm("Sure?", t));
  expect(await sure("y\n")).toBe(true);
  expect(await sure("YES\n")).toBe(true);
  for (const typed of ["n\n", "\n", "yep\n", ""]) {
    expect(await sure(typed)).toBe(false);
  }
});

test("tells no profile apart from cancelling", async () => {
  const profile = { name: "a", resources: [], packages: [], settings: {} };
  const choice = (typed: string) =>
    answer(typed, (t) => chooseProfile([profile], undefined, t));
  expect(await choice("2\n1\n")).toBe(profile);
  expect(await choice("\n")).toBeNull();
  expect(await choice("")).toBeUndefined();
});

test("asks how to apply a profile until the answer is clear", async () => {
  const mode = (typed: string) => answer(typed, (t) => chooseMode(t));
  expect(await mode("\nx\nupdate\n")).toBe("update");
  expect(await mode("r\n")).toBe("reset");
  expect(await mode("\n")).toBeUndefined();
});
