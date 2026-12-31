import { useState } from "react";
import {
  assertKeyName,
  assertNotModelHost,
  parseHeader,
  parseKeyHost,
} from "../../../../src/core/service-names.ts";
import { Button, Checkbox, Sheet, TextField } from "../design/index.ts";
import { useAbout, useKeys, useModels } from "../rho/context.tsx";
import { useEnterService } from "./enter-service.tsx";
import { problemWith, SameCommand } from "./parts.tsx";
import { type Route, useOpen } from "./route.tsx";

/** Add an API key for a service. `sbx` asks for the key itself afterwards. */
export function AddServiceKey({
  name: given = "",
  back,
}: {
  name?: string | undefined;
  /** Where to go afterwards, or if the user cancels. */
  back?: Route | undefined;
}) {
  const open = useOpen();
  const enter = useEnterService();
  const { terminal } = useAbout();
  const { data: keys } = useKeys();
  const { data: providers = [] } = useModels();
  const [name, setName] = useState(given.toUpperCase());
  const [hosts, setHosts] = useState([{ id: 0, value: "" }]);
  const [hasHeader, setHasHeader] = useState(false);
  const [header, setHeader] = useState("X-Api-Key");
  /** The fields that the user has left. Others don't show a problem yet. */
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const leave = (field: string) =>
    setLeft((before) => new Set(before).add(field));

  const nameProblem = keys?.some(({ variable }) => variable === name)
    ? "You have a key with this name already."
    : providers.some(({ provider }) => provider === name)
      ? "A model provider has this name."
      : problemWith(() => assertKeyName(name));
  const hostProblem = (value: string) =>
    problemWith(() => assertNotModelHost([parseKeyHost(value)], providers));
  const typed = hosts
    .map(({ value }) => value.trim())
    .filter((value) => value !== "");
  const headerProblem = hasHeader && problemWith(() => parseHeader(header));
  const isReady =
    !nameProblem &&
    !headerProblem &&
    typed.length > 0 &&
    !typed.some(hostProblem);

  const add = () =>
    enter(
      {
        is: "add-key",
        key: {
          name,
          hosts: [...new Set(typed.map(parseKeyHost))],
          ...(hasHeader && { header }),
        },
      },
      back,
    );
  const goBack = () => open(back ?? { screen: "services" });
  return (
    <Sheet
      title="Add an API key"
      parent={{ label: back ? "Back" : "Services", open: goBack }}
      about="For a skill, script or MCP server that calls a service."
      gap={24}
    >
      <div className="columns is-far">
        <section className="stack-5 new-project-form">
          <TextField
            label="Name"
            mono
            placeholder="FIRECRAWL_API_KEY"
            value={name}
            onChange={(event) =>
              setName(
                event.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, "_"),
              )
            }
            onBlur={() => name && leave("name")}
            error={left.has("name") && nameProblem}
            hint="The variable that the skill or script reads. Its documentation says which."
          />
          <div className="stack-2">
            {hosts.map(({ id, value }, index) => (
              <TextField
                key={id}
                label={index === 0 ? "Send it only to" : `Address ${index + 1}`}
                mono
                placeholder="api.example.com"
                value={value}
                onChange={(event) =>
                  setHosts((before) =>
                    before.map((host) =>
                      host.id === id ? { id, value: event.target.value } : host,
                    ),
                  )
                }
                onBlur={() => leave(`host ${id}`)}
                error={
                  left.has(`host ${id}`) &&
                  value.trim() !== "" &&
                  hostProblem(value.trim())
                }
                hint={index === 0 && "sbx adds the key only to https requests."}
                action={
                  index > 0 && (
                    <Button
                      kind="quiet"
                      icon="cross"
                      label={`Remove address ${index + 1}`}
                      onClick={() =>
                        setHosts((before) =>
                          before.filter((host) => host.id !== id),
                        )
                      }
                    />
                  )
                }
              />
            ))}
            <div>
              <Button
                size="sm"
                icon="plus"
                onClick={() =>
                  setHosts((before) => [
                    ...before,
                    { id: (before.at(-1)?.id ?? 0) + 1, value: "" },
                  ])
                }
              >
                Another address
              </Button>
            </div>
          </div>
          <div className="stack-2">
            <Checkbox
              checked={hasHeader}
              onChange={(event) => setHasHeader(event.target.checked)}
            >
              The service has its own header for the key
            </Checkbox>
            {hasHeader && (
              <TextField
                label="Header"
                mono
                value={header}
                onChange={(event) => setHeader(event.target.value.trim())}
                error={headerProblem}
              />
            )}
          </div>
          <div className="line">
            <Button kind="main" disabled={!isReady} onClick={add}>
              Add and enter key…
            </Button>
            <Button kind="quiet" onClick={goBack}>
              Cancel
            </Button>
          </div>
        </section>
        <section className="stack-5 side-column">
          <div className="lines">
            <h2 className="t-head">Pi never sees the key</h2>
            <p className="mid">
              You enter it in {terminal} in the next step, and sbx keeps it. Pi
              gets a stand-in, and sbx swaps in the key on the way to the
              service.
            </p>
          </div>
          <div className="lines">
            <h2 className="t-head">This won’t work for</h2>
            <ul className="mid">
              <li className="rho-row">Database passwords</li>
              <li className="rho-row">
                Services that need signed requests, such as AWS
              </li>
              <li className="rho-row">
                Keys that go in the address or the body
              </li>
            </ul>
          </div>
        </section>
      </div>
      {isReady && (
        <SameCommand
          command={[
            `rho key add ${name} --host ${typed.map(quoted).join(" ")}`,
            ...(hasHeader ? [`--header ${header}`] : []),
          ].join(" ")}
        />
      )}
    </Sheet>
  );
}

/** The shell would look for files with a star. */
const quoted = (host: string) => (host.includes("*") ? `'${host}'` : host);
