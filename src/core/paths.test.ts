import { expect, test } from "vitest";
import { storagePaths } from "./paths.ts";

test("keeps all data under ~/.config/rho", () => {
  expect(storagePaths("/home/me")).toEqual({
    root: "/home/me/.config/rho",
    modelsFile: "/home/me/.config/rho/models.json",
    keysFile: "/home/me/.config/rho/keys.json",
    libraryDir: "/home/me/.config/rho/library",
    projectsDir: "/home/me/.config/rho/projects",
  });
});
