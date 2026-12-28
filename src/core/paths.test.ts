import { expect, test } from "vitest";
import { storagePaths } from "./paths.ts";

test("keeps all data under ~/.config/rho", () => {
  expect(storagePaths("/home/me")).toEqual({
    root: "/home/me/.config/rho",
    configFile: "/home/me/.config/rho/config.json",
    library: "/home/me/.config/rho/library",
    projects: "/home/me/.config/rho/projects",
  });
});
