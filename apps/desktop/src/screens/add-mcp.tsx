import { useState } from "react";
import {
  assertServerName,
  parseHeader,
  parseServerUrl,
} from "../../../../src/core/service-names.ts";
import {
  Button,
  Notice,
  Radio,
  Segmented,
  Sheet,
  TextField,
} from "../design/index.ts";
import { useAbout, useMcpServers } from "../rho/context.tsx";
import { useEnterService } from "./enter-service.tsx";
import { EMPTY_SERVER } from "./local-server.tsx";
import { Problem, problemWith, SameCommand } from "./parts.tsx";
import { type Route, useOpen } from "./route.tsx";

/** How the user gets into the server. */
type Way = "login" | "key" | "open";

const ACTIONS: Record<Way, string> = {
  login: "Add and sign in…",
  key: "Add and enter key…",
  open: "Add server",
};

/** Such as `linear` for `https://mcp.linear.app/mcp`. */
function suggestedName(address: string): string {
  if (!URL.canParse(address)) return "";
  const parts = new URL(address).hostname.split(".");
  return parts.at(-2) ?? "";
}

/** Add a remote MCP server. `sbx` asks for its key or login afterwards. */
export function AddMcp({
  name: given,
  back,
}: {
  /** The name that a project lists already. */
  name?: string | undefined;
  /** Where to go afterwards, or if the user cancels. */
  back?: Route | undefined;
}) {
  const open = useOpen();
  const enter = useEnterService();
  const { terminal } = useAbout();
  const { data: servers, error } = useMcpServers();
  const [address, setAddress] = useState("");
  const [typedName, setName] = useState(given);
  const [way, setWay] = useState<Way>("login");
  const [header, setHeader] = useState("Authorization");
  const [left, setLeft] = useState(false);

  const url = address.trim();
  const name = typedName ?? suggestedName(url);
  const urlProblem = problemWith(() => parseServerUrl(url));
  const nameProblem = servers?.some((server) => server.name === name)
    ? "You have a server with this name already."
    : problemWith(() => assertServerName(name));
  const headerProblem = way === "key" && problemWith(() => parseHeader(header));
  // Without the list, a server of the same name could be there already.
  const isReady = servers && !urlProblem && !nameProblem && !headerProblem;

  const add = () =>
    enter(
      {
        is: "add-server",
        server: { name, url, ...(way === "key" && { header }) },
        signsIn: way === "login",
      },
      back,
    );
  const goBack = () => open(back ?? { screen: "services" });
  return (
    <Sheet
      title="Add an MCP server"
      parent={{ label: back ? "Back" : "Services", open: goBack }}
      gap={28}
    >
      {!given && (
        <div>
          <Segmented
            label="Where it runs"
            options={[
              { value: "web", label: "On the web" },
              { value: "sandbox", label: "In the sandbox" },
            ]}
            value="web"
            onChange={(where) =>
              where === "sandbox" &&
              open({ screen: "add-resource", server: EMPTY_SERVER })
            }
          />
        </div>
      )}
      <Problem error={error} />
      <section className="stack-5 narrow">
        <TextField
          label="Address"
          mono
          placeholder="https://mcp.example.com/mcp"
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          onBlur={() => setLeft(url !== "")}
          error={left && url !== "" && urlProblem}
          hint="The service’s documentation has it."
        />
        <TextField
          label="Name"
          value={name}
          onChange={(event) => setName(event.target.value.trim())}
          error={name !== "" && nameProblem}
          hint={given && "The project lists it by this name."}
        />
        <div className="rho-field">
          <span className="t-label" id="way">
            How do you get in?
          </span>
          <div role="radiogroup" aria-labelledby="way">
            <Radio
              className="is-row"
              name="way"
              checked={way === "login"}
              onChange={() => setWay("login")}
              note="In your browser, the way you do on the service’s own site."
            >
              I sign in
            </Radio>
            <Radio
              className="is-row"
              name="way"
              checked={way === "key"}
              onChange={() => setWay("key")}
              note={`You enter it in ${terminal} in the next step.`}
            >
              With an API key
            </Radio>
            <Radio
              className="is-row"
              name="way"
              checked={way === "open"}
              onChange={() => setWay("open")}
              note="Anyone can use this server."
            >
              No sign-in needed
            </Radio>
          </div>
        </div>
        {way === "key" && (
          <TextField
            label="The key goes in this header"
            mono
            value={header}
            onChange={(event) => setHeader(event.target.value.trim())}
            error={headerProblem}
            hint="Most servers use Authorization."
          />
        )}
        <Notice tone="warn">
          {way !== "open" &&
            `In projects that use it, Pi can do whatever ${way === "login" ? "your login" : "the key"} allows. `}
          Pi {way !== "open" && "also "}sends this server what it asks for,
          which can include your code.
        </Notice>
        {servers?.length === 0 && (
          <Notice title="This is your first MCP server">
            Sandboxes from rho 0.1.2 or earlier won’t launch once sbx has a
            server, until you reset them. A reset deletes their sessions.
          </Notice>
        )}
        <div className="line">
          <Button kind="main" disabled={!isReady} onClick={add}>
            {ACTIONS[way]}
          </Button>
          <Button kind="quiet" onClick={goBack}>
            Cancel
          </Button>
        </div>
      </section>
      {isReady && (
        <SameCommand
          command={[
            `rho mcp add ${name} --url ${quoted(url)}`,
            ...(way === "key" ? [`--header ${header}`] : []),
          ].join(" ")}
        />
      )}
    </Sheet>
  );
}

/** The shell would read characters such as `?` and `&` as its own. */
const quoted = (url: string) =>
  /^[\w./:%+=,-]+$/.test(url) ? url : `'${url.replaceAll("'", "'\\''")}'`;
