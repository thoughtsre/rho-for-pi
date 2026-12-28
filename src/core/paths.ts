import { join } from "node:path";

export interface StoragePaths {
  root: string;
  modelsFile: string;
  libraryDir: string;
  projectsDir: string;
}

/** Where rho keeps its data on the host, given the user's home folder. */
export function storagePaths(home: string): StoragePaths {
  const root = join(home, ".config", "rho");
  return {
    root,
    modelsFile: join(root, "models.json"),
    libraryDir: join(root, "library"),
    projectsDir: join(root, "projects"),
  };
}
