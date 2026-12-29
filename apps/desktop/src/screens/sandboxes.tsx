import { useState } from "react";
import { oneLine } from "../../../../src/core/text.ts";
import {
  Button,
  EmptyState,
  Menu,
  Sheet,
  Status,
  Table,
} from "../design/index.ts";
import type { ListedSandbox } from "../rho/client.ts";
import { useProjects, useSandboxes, useShortPath } from "../rho/context.tsx";
import { folderName, sandboxStatus } from "../rho/text.ts";
import { CleanUp, DeleteSandbox, ResetSandbox } from "./delete-dialogs.tsx";
import { Problem } from "./parts.tsx";

type Open =
  "clean" | { reset: ListedSandbox } | { remove: ListedSandbox } | undefined;

export function Sandboxes() {
  const short = useShortPath();
  const { data: sandboxes, error } = useSandboxes();
  const { data: projects } = useProjects();
  const [dialog, setDialog] = useState<Open>();
  const close = () => setDialog(undefined);
  const left =
    sandboxes?.filter(({ workspaceExists }) => !workspaceExists).length ?? 0;
  const projectName = (id: string) => {
    const project = projects?.find((item) => item.id === id);
    return project ? folderName(project.folder) : id;
  };
  return (
    <Sheet
      title="Sandboxes"
      about="Each folder that Pi works in has its own. Sessions live inside."
      actions={
        left > 0 && (
          <Button onClick={() => setDialog("clean")}>
            Clean up {left} left behind
          </Button>
        )
      }
    >
      <Problem error={error} />
      {sandboxes?.length === 0 && (
        <EmptyState title="No sandboxes yet">
          Launch Pi in a project, and rho makes one for its folder.
        </EmptyState>
      )}
      {sandboxes && sandboxes.length > 0 && (
        <Table
          label="Sandboxes"
          minWidth={600}
          columns={[
            { key: "folder", title: "Folder", width: "48%" },
            { key: "project", title: "Project", width: "22%" },
            { key: "status", title: "Status", width: "20%" },
            { key: "more", width: "10%", end: true },
          ]}
          rows={sandboxes.map((sandbox) => {
            const path = oneLine(short(sandbox.workspace));
            return {
              id: sandbox.name,
              folder: <span className="mono">{path}</span>,
              project: projectName(sandbox.projectId),
              status: <Status status={sandboxStatus(sandbox)} />,
              more: (
                <Menu
                  label={`More for ${path}`}
                  items={[
                    ...(sandbox.workspaceExists
                      ? [
                          {
                            label: "Reset sandbox…",
                            onSelect: () => setDialog({ reset: sandbox }),
                          },
                        ]
                      : []),
                    {
                      label: "Delete sandbox…",
                      deletes: true,
                      onSelect: () => setDialog({ remove: sandbox }),
                    },
                  ]}
                />
              ),
            };
          })}
        />
      )}
      {dialog === "clean" && <CleanUp onClose={close} />}
      {typeof dialog === "object" && "reset" in dialog && (
        <ResetSandbox
          name={dialog.reset.name}
          folder={dialog.reset.workspace}
          onClose={close}
        />
      )}
      {typeof dialog === "object" && "remove" in dialog && (
        <DeleteSandbox
          name={dialog.remove.name}
          folder={dialog.remove.workspace}
          onClose={close}
        />
      )}
    </Sheet>
  );
}
