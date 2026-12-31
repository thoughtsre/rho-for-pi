import { join } from "node:path";

export interface StoragePaths {
  root: string;
  modelsFile: string;
  /** What rho knows about the keys that aren't for models. */
  keysFile: string;
  libraryDir: string;
  projectsDir: string;
}

/** Where rho keeps its data on the host, given the user's home folder. */
export function storagePaths(home: string): StoragePaths {
  const root = join(home, ".config", "rho");
  return {
    root,
    modelsFile: join(root, "models.json"),
    keysFile: join(root, "keys.json"),
    libraryDir: join(root, "library"),
    projectsDir: join(root, "projects"),
  };
}
