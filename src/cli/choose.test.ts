import { PassThrough } from "node:stream";
import { expect, test } from "vitest";
import type { Project } from "../core/project.ts";
import { chooseProject } from "./choose.ts";

const projects = ["app", "notes"].map(
  (id): Project => ({
    id,
    folder: `/code/${id}`,
    folderExists: true,
    skillsDir: "",
    extensionsDir: "",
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
  const chosen = await chooseProject(projects, input, output);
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
