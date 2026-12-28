import { join } from "node:path";

export interface StoragePaths {
  root: string;
  configFile: string;
  library: string;
  projects: string;
}

/** Where rho keeps its data on the host, given the user's home folder. */
export function storagePaths(home: string): StoragePaths {
  const root = join(home, ".config", "rho");
  return {
    root,
    configFile: join(root, "config.json"),
    library: join(root, "library"),
    projects: join(root, "projects"),
  };
}
