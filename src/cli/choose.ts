import { createInterface } from "node:readline";
import type { Project } from "../core/project.ts";

/** Ask for a project by number. Resolves to undefined if the user cancels. */
export async function chooseProject(
  projects: Project[],
  input: NodeJS.ReadableStream,
  output: NodeJS.WritableStream,
): Promise<Project | undefined> {
  const width = Math.max(...projects.map(({ id }) => id.length));
  projects.forEach(({ id, folder }, i) => {
    output.write(
      `${String(i + 1).padStart(3)}  ${id.padEnd(width)}  ${folder}\n`,
    );
  });
  const lines = createInterface({ input, output });
  lines.setPrompt(`Project (1-${projects.length}): `);
  let open = true;
  lines.once("close", () => {
    open = false;
  });
  lines.prompt();
  try {
    // The loop also ends on Ctrl+C and Ctrl+D.
    for await (const line of lines) {
      const text = line.trim();
      const project = /^\d+$/.test(text) && projects[Number(text) - 1];
      if (project) return project;
      // Lines can still arrive after the input has closed.
      if (open) lines.prompt();
    }
    output.write("\n");
    return undefined;
  } finally {
    lines.close();
  }
}
