import { useState } from "react";
import {
  Button,
  Dialog,
  Icon,
  Radio,
  Select,
  Sheet,
  TextField,
} from "../design/index.ts";
import { useApproval } from "../rho/approval.tsx";
import { type Operation, operations } from "../rho/client.ts";
import { useAbout, useLoaded, useRho, useShortPath } from "../rho/context.tsx";
import { useDrops } from "../rho/drops.ts";
import { resourceName } from "../rho/text.ts";
import { Changed, Facts, Problem } from "./parts.tsx";
import { useOpen } from "./route.tsx";

const TYPES = [
  { id: "skill", label: "Skill", shape: "A folder with a SKILL.md" },
  {
    id: "extension",
    label: "Extension",
    shape: "A .ts or .js file, or a folder with an index.ts or index.js",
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
];
const NEW = "";

export function AddResource({
  path: given,
  forProject,
}: {
  path?: string | undefined;
  forProject?: string | undefined;
}) {
  const rho = useRho();
  const open = useOpen();
  const short = useShortPath();
  const { home } = useAbout();
  const { data: resources } = useLoaded("resources", rho.resources);
  const useCases = [...new Set(resources?.map(({ useCase }) => useCase))];
  const [picked, setPicked] = useState<string>();
  const [newName, setNewName] = useState("");
  const [type, setType] = useState("skill");
  const [source, setSource] = useState(given ? short(given) : "");
  const [adding, setAdding] = useState<Operation<"addResources">>();
  const over = useDrops(([first, ...others]) => {
    if (first) setAdding(operations.addResources([first, ...others], {}));
  });

  const isPackage = type === "package";
  const choice = picked ?? useCases[0] ?? NEW;
  const useCase = choice === NEW ? newName.trim() : choice;
  const add = () => {
    const text = source.trim();
    const from = isPackage
      ? `npm:${text.replace(/^npm:/, "")}`
      : text.replace(/^~(?=\/)/, home);
    setAdding(
      operations.addResources([from], {
        useCase,
        type: isPackage ? undefined : type,
      }),
    );
  };
  const choose = async () => {
    const path = await rho.host.choose(
      type === "skill" ? "folder" : "file",
      "Choose what to add",
    );
    if (path) setSource(short(path));
  };
  const chooseFolder = async () => {
    const path = await rho.host.choose("folder", "Choose a use-case folder");
    if (path) setAdding(operations.addResources([path], {}));
  };
  const back = () =>
    open(
      forProject === undefined
        ? { screen: "library" }
        : { screen: "profile", forProject },
    );

  return (
    <div className={over ? "drop-target is-dropping" : "drop-target"}>
      <Sheet
        title="Add to library"
        parent={{
          label: forProject === undefined ? "Library" : "New profile",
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
                    onChange={() => {
                      setType(id);
                      setSource("");
                    }}
                  >
                    <span className="pick-row">
                      <span>{label}</span>
                      <span className="t-cap">{shape}</span>
                    </span>
                  </Radio>
                ))}
              </div>
            </div>
            <TextField
              label={isPackage ? "Package and version" : "Path"}
              mono
              placeholder={isPackage ? "@scope/name@1.2.3" : "~/path/to/it"}
              value={source}
              onChange={(event) => setSource(event.target.value)}
              hint={
                isPackage
                  ? "Use an exact version. Pi installs it inside the sandbox, never on this Mac."
                  : "rho copies it. Nothing in it runs on this Mac."
              }
              action={!isPackage && <Button onClick={choose}>Choose…</Button>}
            />
            <div className="line">
              <Button
                kind="main"
                disabled={!source.trim() || !useCase}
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
          operation={adding}
          onClose={() => setAdding(undefined)}
          onDone={back}
        />
      )}
    </div>
  );
}

/** Add what the user dropped. If rho can't tell what it is, ask. */
export function AddFolder({
  paths,
  onClose,
}: {
  paths: string[];
  onClose: () => void;
}) {
  const open = useOpen();
  const [first] = paths;
  return (
    <Confirm
      operation={operations.addResources(paths, {})}
      onClose={onClose}
      onDone={onClose}
      {...(paths.length === 1 &&
        first && {
          onAsk: () => open({ screen: "add-resource", path: first }),
        })}
    />
  );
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
          : "rho copies these. Nothing in them runs on this Mac.")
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
            ["Adds", names(plan.adds)],
            ["Replaces", names(plan.replaces)],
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
