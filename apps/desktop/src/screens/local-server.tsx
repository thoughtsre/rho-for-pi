import { assertLocalServerName } from "../../../../src/core/service-names.ts";
import { oneLine } from "../../../../src/core/text.ts";
import { Button, Checkbox, TextField } from "../design/index.ts";
import { type Operation, operations } from "../rho/client.ts";
import { useKeys } from "../rho/context.tsx";
import { serviceKeys } from "../rho/services.ts";
import { capital } from "../rho/text.ts";
import { problemWith } from "./parts.tsx";

/** What the user filled in for an MCP server that runs in the sandbox. */
export interface LocalServerForm {
  /** A package with its version, or the path of a .json file. */
  source: string;
  /** Undefined until the user types one. */
  name?: string | undefined;
  /** The variables of the API keys that it reads. */
  keys: string[];
}

export const EMPTY_SERVER: LocalServerForm = { source: "", keys: [] };

const isFile = (source: string) =>
  /^[~/.]/.test(source) || /\.json$/i.test(source);

const isExact = (source: string) =>
  /^[^\s]*[^\s@]@\d+\.\d+\.\d+(-[\w.-]+)?$/.test(source);

/** Such as `firecrawl` for `firecrawl-mcp@3.2.1`. */
function suggestedName(source: string): string {
  const name = source.replace(/^(npm:)?(@[^/]*\/)?/, "").replace(/@.*$/, "");
  const words = name
    .split(/[^A-Za-z0-9]+/)
    .filter((word) => word && !/^(mcp|server)$/i.test(word));
  return words.join("-") || name.replace(/[^A-Za-z0-9_-]/g, "");
}

const nameOf = ({ name, source }: LocalServerForm) =>
  name ?? suggestedName(source.trim());

/** Undefined while something is missing, or isn't right. */
export function addLocalServer(
  form: LocalServerForm,
  useCase: string,
  home: string,
): Operation<"addResources"> | undefined {
  const source = form.source.trim();
  if (!source || !useCase) return undefined;
  if (isFile(source)) {
    const path = source.replace(/^~(?=\/)/, home);
    return operations.addResources([path], { useCase, type: "mcp" });
  }
  const name = nameOf(form);
  if (!isExact(source) || problemWith(() => assertLocalServerName(name)))
    return undefined;
  return operations.addResources([`npm:${source.replace(/^npm:/, "")}`], {
    ...{ useCase, type: "mcp", name },
    keys: form.keys,
  });
}

/** Which package or file starts the server, and which keys it needs. */
export function LocalServerFields({
  form,
  onChange,
  onChoose,
  onAddKey,
}: {
  form: LocalServerForm;
  onChange: (form: LocalServerForm) => void;
  onChoose: () => void;
  onAddKey: () => void;
}) {
  const { data: allKeys } = useKeys();
  const keys = serviceKeys(allKeys) ?? [];
  const source = form.source.trim();
  const name = nameOf(form);
  const nameProblem =
    name !== "" && problemWith(() => assertLocalServerName(name));
  return (
    <>
      <TextField
        label="Package and version"
        mono
        placeholder="firecrawl-mcp@3.2.1"
        value={form.source}
        onChange={(event) => onChange({ ...form, source: event.target.value })}
        hint={
          isFile(source)
            ? "rho copies this file, which says how to start the server and which keys it reads."
            : source === "" || isExact(source)
              ? "From npm. If it isn’t there, choose a .json file that says how to start it."
              : "Add an exact version, such as @3.2.1, so that the server can’t change by itself."
        }
        action={<Button onClick={onChoose}>Choose a file…</Button>}
      />
      {!isFile(source) && (
        <>
          <TextField
            label="Name"
            value={name}
            onChange={(event) =>
              onChange({ ...form, name: event.target.value.trim() })
            }
            error={nameProblem && capital(nameProblem)}
          />
          <div className="rho-field">
            <span className="t-label" id="needed-keys">
              API keys it needs
            </span>
            {/* A fieldset brings its own border and layout. */}
            {/* biome-ignore lint/a11y/useSemanticElements: see above */}
            <div role="group" aria-labelledby="needed-keys">
              {keys.map(({ variable, host }) => (
                <Checkbox
                  key={variable}
                  checked={form.keys.includes(variable)}
                  onChange={(event) =>
                    onChange({
                      ...form,
                      keys: event.target.checked
                        ? [...form.keys, variable]
                        : form.keys.filter((key) => key !== variable),
                    })
                  }
                >
                  <span className="spread">
                    <span className="mono reads">{variable}</span>{" "}
                    <span className="t-cap">{host && oneLine(host)}</span>
                  </span>
                </Checkbox>
              ))}
            </div>
            <div>
              <Button size="sm" icon="plus" onClick={onAddKey}>
                Add a key
              </Button>
            </div>
          </div>
        </>
      )}
    </>
  );
}

/** What such a server can do. */
export function AboutLocalServers() {
  return (
    <div className="lines">
      <h2 className="t-head">In the sandbox, with Pi</h2>
      <ul className="mid">
        <li className="rho-row">It can read and change the project’s folder</li>
        <li className="rho-row">It can’t open anything else on this Mac</li>
        <li className="rho-row">
          It gets a stand-in for each key. sbx swaps in the real one on the way
          out.
        </li>
      </ul>
    </div>
  );
}
