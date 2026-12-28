import { expect, test } from "vitest";
import { storagePaths } from "./paths.ts";

test("keeps all data under ~/.config/rho", () => {
  expect(storagePaths("/home/me")).toEqual({
    root: "/home/me/.config/rho",
    modelsFile: "/home/me/.config/rho/models.json",
    libraryDir: "/home/me/.config/rho/library",
    projectsDir: "/home/me/.config/rho/projects",
  });
});
