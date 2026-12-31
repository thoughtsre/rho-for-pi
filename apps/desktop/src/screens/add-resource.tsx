import { useState } from "react";
import {
  Button,
  Dialog,
  Icon,
  Notice,
  Radio,
  Select,
  Sheet,
  TextField,
} from "../design/index.ts";
import { useApproval } from "../rho/approval.tsx";
import { type Operation, operations, type Preview } from "../rho/client.ts";
import { useAbout, useLoaded, useRho, useShortPath } from "../rho/context.tsx";
import { useDrops } from "../rho/drops.ts";
import { packageParts, resourceName } from "../rho/text.ts";
import {
  AboutLocalServers,
  addLocalServer,
  EMPTY_SERVER,
  LocalServerFields,
  type LocalServerForm,
} from "./local-server.tsx";
import { Changed, Facts, Problem } from "./parts.tsx";
import { type NewProjectForm, useOpen } from "./route.tsx";

const TYPES = [
  { id: "skill", label: "Skill", shape: "A folder with a SKILL.md" },
  {
    id: "extension",
    label: "Extension",
    shape:
      "A published package, a .ts or .js file, or a folder with an index.ts or index.js",
  },
  {
    id: "prompt",
    label: "Prompt",
    shape: "A .md file that becomes a slash command",
  },
  { id: "agent", label: "Agent", shape: "A .md file for pi-subagents" },
  { id: "workflow", label: "Workflow", shape: "A .js file for pi-subagents" },
  {
    id: "script",
    label: "Script",
    shape: "A helper that skills or workflows run",
  },
  {
    id: "package",
    label: "Package",
    shape: "A published Pi package, from npm",
  },
  {
    id: "mcp",
    label: "MCP server",
    shape: "Gives Pi tools, and runs in the sandbox",
  },
];
const NEW = "";

/** What to type for the types that can be a package. */
const PACKAGES: Record<string, { label: string; hint: string }> = {
  extension: {
    label: "Package, or path",
    hint: "For a package without a version, rho uses npm’s current one. Nothing in it runs on this Mac.",
  },
  package: {
    label: "Package",
    hint: "Without a version, rho uses npm’s current one. Pi installs it inside the sandbox, never on this Mac.",
  },
};

/** What the dialog is about. */
interface Adding {
  operation: Operation<"addResources">;
  /** A file or folder that rho has to recognise, because nobody said what it is. */
  unknown?: string | undefined;
}

export function AddResource({
  useCase: from,
  forProject,
  server: givenServer,
}: {
  /** The use-case whose page the user came from. */
  useCase?: string | undefined;
  forProject?: NewProjectForm | undefined;
  /** Start with an MCP server. */
  server?: LocalServerForm | undefined;
}) {
  const rho = useRho();
  const open = useOpen();
  const short = useShortPath();
  const { home } = useAbout();
  const { data: resources } = useLoaded("resources", rho.resources);
  const useCases = [...new Set(resources?.map(({ useCase }) => useCase))];
  const [picked, setPicked] = useState<string>();
  const [newName, setNewName] = useState("");
  const [type, setType] = useState(givenServer ? "mcp" : "skill");
  const [server, setServer] = useState(givenServer ?? EMPTY_SERVER);
  const [source, setSource] = useState("");
  const [adding, setAdding] = useState<Adding>();
  const addUnknown = (paths: string[]) =>
    setAdding({
      operation: operations.addResources(paths, {}),
      unknown: paths.length === 1 ? paths[0] : undefined,
    });
  const over = useDrops(addUnknown);

  const isPackage = type === "package";
  const isServer = type === "mcp";
  const named = PACKAGES[type];
  const start = useCases.find((name) => name === from) ?? useCases[0];
  const choice = picked ?? start ?? NEW;
  const useCase = choice === NEW ? newName.trim() : choice;
  const pickType = (id: string) => {
    setType(id);
    // Keep what the user typed already.
    if (id === "mcp" && !server.source) setServer({ ...server, source });
  };
  const serverOperation = addLocalServer(server, useCase, home);
  const add = () => {
    if (isServer) {
      if (serverOperation) setAdding({ operation: serverOperation });
      return;
    }
    const text = source.trim();
    const from = isPackage
      ? `npm:${text.replace(/^npm:/, "")}`
      : text.replace(/^~(?=\/)/, home);
    setAdding({
      operation: operations.addResources([from], {
        useCase,
        type: isPackage ? undefined : type,
      }),
    });
  };
  const choose = async (kind: "file" | "folder") => {
    const path = await rho.host.choose(kind, "Choose what to add");
    if (!path) return;
    if (isServer) setServer((before) => ({ ...before, source: short(path) }));
    else setSource(short(path));
  };
  const chooseFolder = async () => {
    const path = await rho.host.choose("folder", "Choose a use-case folder");
    if (path) addUnknown([path]);
  };
  const chooseButtons =
    type === "extension" ? (
      <>
        <Button onClick={() => choose("file")}>Choose file…</Button>
        <Button onClick={() => choose("folder")}>Choose folder…</Button>
      </>
    ) : (
      !isPackage && (
        <Button onClick={() => choose(type === "skill" ? "folder" : "file")}>
          Choose…
        </Button>
      )
    );
  const back = () =>
    open(
      forProject
        ? { screen: "profile", forProject }
        : { screen: "library", useCase: from },
    );

  return (
    <div className={over ? "drop-target is-dropping" : "drop-target"}>
      <Sheet
        title="Add to library"
        parent={{
          label: forProject ? "New profile" : (from ?? "Library"),
          open: back,
        }}
        gap={24}
      >
        <div className="columns is-far">
          <section className="stack-5 new-project-form">
            <div className="rho-field">
              <Select
                label="Use-case"
                value={choice}
                onChange={(event) => setPicked(event.target.value)}
                options={[
                  ...useCases.map((name) => ({ value: name, label: name })),
                  { value: NEW, label: "New use-case…" },
                ]}
              />
              {choice === NEW && (
                <TextField
                  label="Name of the new use-case"
                  placeholder="writing"
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                  hint="Lowercase letters, digits and dashes, starting with a letter."
                />
              )}
            </div>
            <div className="rho-field">
              <span className="t-label" id="type">
                What is it?
              </span>
              <div role="radiogroup" aria-labelledby="type">
                {TYPES.map(({ id, label, shape }) => (
                  <Radio
                    key={id}
                    className="is-row is-snug"
                    name="type"
                    checked={type === id}
                    onChange={() => pickType(id)}
                  >
                    <span className="pick-row">
                      <span>{label}</span>
                      <span className="t-cap">{shape}</span>
                    </span>
                  </Radio>
                ))}
              </div>
            </div>
            {isServer ? (
              <>
                <Notice
                  action={
                    <Button
                      size="sm"
                      onClick={() => open({ screen: "services" })}
                    >
                      Open Services
                    </Button>
                  }
                >
                  A server on the web, such as Linear’s, belongs in Services.
                </Notice>
                <LocalServerFields
                  form={server}
                  onChange={setServer}
                  onChoose={() => choose("file")}
                  onAddKey={() =>
                    open({
                      screen: "add-service-key",
                      back: {
                        screen: "add-resource",
                        useCase: choice || from,
                        ...(forProject && { forProject }),
                        server,
                      },
                    })
                  }
                />
              </>
            ) : (
              <TextField
                label={named?.label ?? "Path"}
                mono
                placeholder={named ? "@scope/name" : "~/path/to/it"}
                value={source}
                onChange={(event) => setSource(event.target.value)}
                hint={
                  named?.hint ??
                  "rho copies it. Nothing in it runs on this Mac."
                }
                action={chooseButtons}
              />
            )}
            <div className="line">
              <Button
                kind="main"
                disabled={
                  isServer ? !serverOperation : !source.trim() || !useCase
                }
                onClick={add}
              >
                Add to library
              </Button>
              <Button kind="quiet" onClick={back}>
                Cancel
              </Button>
            </div>
          </section>
          <section className="stack side-column">
            {isServer && <AboutLocalServers />}
            <div className="drop">
              <Icon name="import" size={28} />
              <div>
                <h2 className="t-head">Or drop a whole folder</h2>
                <p className="mid balance">
                  rho takes every resource in it, and tells you what it skipped.
                </p>
              </div>
              <Button onClick={chooseFolder}>Choose a folder…</Button>
            </div>
            <p className="t-cap">
              rho copies what you add. If you change the original later, add it
              again. rho asks before replacing anything.
            </p>
          </section>
        </div>
      </Sheet>
      {adding && (
        <Confirm
          operation={adding.operation}
          onClose={() => setAdding(undefined)}
          onDone={back}
          {...(adding.unknown && {
            onAsk: () => {
              setSource(short(adding.unknown ?? ""));
              setAdding(undefined);
            },
          })}
        />
      )}
    </div>
  );
}

/** Whether a resource such as `coding/packages/@scope/name` is a package. */
function isPackageId(id: string): boolean {
  return id.split("/")[1] === "packages";
}

function whatHappens({
  adds,
  replaces,
  packages,
}: Preview<"addResources">): string {
  const copies = [...adds, ...replaces].some((id) => !isPackageId(id));
  if ([...adds, ...replaces].every((id) => id.split("/")[1] === "mcp"))
    return "Pi starts it inside the sandbox.";
  if (packages.length === 0) return "rho copies these.";
  return copies
    ? "rho copies the files, and Pi installs the packages in the sandbox."
    : "Pi installs these in the sandbox.";
}

function Confirm({
  operation,
  onClose,
  onDone,
  onAsk,
}: {
  operation: Operation<"addResources">;
  onClose: () => void;
  onDone: () => void;
  /** Open the form, where the user can say what it is. */
  onAsk?: () => void;
}) {
  const { plan, error, changed, working, approve } = useApproval(operation);
  const names = (ids: string[]) => ids.map(resourceName).join(", ");
  const replaces = plan ? plan.replaces.length : 0;
  const nothing = plan && plan.adds.length + replaces === 0;
  const go = async () => {
    if (await approve()) onDone();
  };
  return (
    <Dialog
      title={
        error
          ? "rho can’t add this"
          : replaces > 0
            ? "Replace what is in the library?"
            : "Add to the library?"
      }
      text={
        plan &&
        (nothing
          ? "The library has all of this already."
          : `${whatHappens(plan)} Nothing in them runs on this Mac.`)
      }
      onClose={onClose}
      actions={
        <>
          <Button kind="quiet" onClick={onClose}>
            {nothing ? "Close" : "Cancel"}
          </Button>
          {error && onAsk && (
            <Button kind="main" onClick={onAsk}>
              Say what it is
            </Button>
          )}
          {!nothing && !(error && onAsk) && (
            <Button kind="main" disabled={!plan || working} onClick={go}>
              {replaces > 0 ? "Add and replace" : "Add to library"}
            </Button>
          )}
        </>
      }
    >
      <Changed show={changed} />
      <Problem error={error} />
      {plan && (
        <Facts
          look="is-boxed"
          facts={[
            ["Adds", names(plan.adds.filter((id) => !isPackageId(id)))],
            ["Replaces", names(plan.replaces)],
            [
              "Packages",
              plan.packages.length > 0 && (
                <ul>
                  {[...new Set(plan.packages)].map((source) => {
                    const { name, version } = packageParts(source);
                    return <li key={source}>{`${name} ${version}`}</li>;
                  })}
                </ul>
              ),
            ],
            ["Same", names(plan.unchanged)],
            [
              "Skipped",
              plan.skipped.length > 0 && (
                <ul>
                  {plan.skipped.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              ),
            ],
          ]}
        />
      )}
    </Dialog>
  );
}
