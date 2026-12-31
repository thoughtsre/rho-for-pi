# MCP servers and service keys

**Status:** designed, not built. The formats, commands and launch steps below don't exist yet. Only one part is in place: rho creates sandboxes with `--static-mcp none`. [Issue #3](https://github.com/thoughtsre/rho-for-pi/issues/3) has the open questions and build steps.

## Goal

A profile can give its projects MCP servers, and API keys for services other than models. Firecrawl, Linear and GitHub are examples. Nothing in rho should be specific to one service.

The rules for model keys apply here too. A key or login stays outside the sandbox, rho never sees it, and a project gets only what its profile lists.

## Three routes

```txt
sandbox                                sbx, outside the sandbox
┌───────────────────────────┐          ┌───────────────────────┐
│ Pi                        │  1. MCP  │ gateway               │
│  ├────────────────────────┼─────────►│  adds a key or login  ├──► remote MCP server
│  │                        │          ├───────────────────────┤
│  ├─► local MCP server ────┼─────────►│ proxy                 │
│  │                        │ 2. HTTPS │  replaces a           ├──► the service's API
│  └─► skill, script or CLI ┼─────────►│  placeholder          │
│                           │ 3. HTTPS │                       │
└───────────────────────────┘          └───────────────────────┘
```

| Route | For | What holds the key | How Pi finds it |
| --- | --- | --- | --- |
| 1. Gateway | Remote MCP servers, with a key or an OAuth login | `sbx`, for the gateway | The image's `mcp.json` already names the gateway |
| 2. In the sandbox | Local MCP servers, such as an npm package | `sbx`, as a custom secret | rho adds the server to Pi's `mcp.json` |
| 3. Environment variable | Skills, scripts and CLIs that call an API | `sbx`, as a custom secret | The variable holds a placeholder |

Routes 2 and 3 use the same keys. A local server reads the variable that a script would.

### Remote servers

The user registers a server once with `sbx mcp add`, and signs in or stores its key there. The gateway calls the server, so the sandbox sees only the tools and their results.

### Local servers

A local server runs inside the sandbox. It can see the workspace, and a bad one can't reach the rest of the Mac. Its package needs an exact version, like Pi packages.

### Placeholders

`sbx` stores the key with a random placeholder and the hosts that it is for. The proxy replaces the placeholder in request headers to those hosts.

rho must not store the key with `sbx secret set-custom --env`. That option sets the variable in every sandbox. rho passes the variable itself, and only to projects that list the key.

## Who controls access

The profile chooses the servers and keys. `rho init` copies the choice to the project, as it does for models. Each launch enforces it from the host, where Pi can't change it:

- **Remote servers:** rho attaches the project's servers with `sbx mcp load`, and detaches all others with `sbx mcp unload`.
- **Keys:** rho passes a key's placeholder only if the project lists the key.

A sandbox must also start without servers. In the gateway's default mode, code in the sandbox can find and attach every server that is registered with `sbx`. `--static-mcp none` removes the tools for this.

### Why not `mcp.json`

- Pi and its extensions can edit the file, because it is inside the sandbox.
- The gateway doesn't depend on it. Any code in the sandbox can call the gateway's address, without a token.
- It has one entry for the whole gateway, not one for each server.

`mcp.json` only tells Pi what to connect to.

### Why not network rules

The gateway's requests don't pass through the sandbox's network rules. In a test, a tool call worked while the server's host was blocked for that sandbox.

### What a random placeholder doesn't do

A sandbox without the placeholder can reach the service, but can't use the key. This is weaker than the [block for model servers](../decisions/011-profiles-choose-models.md#blocking): a sandbox that saved the placeholder can use the key until the user replaces it. Whether that is enough is still open.

## Proposed formats

A profile and a project get three optional fields:

```json
{
  "mcpServers": ["linear"],
  "keys": ["FIRECRAWL_API_KEY"],
  "env": { "LOG_LEVEL": "debug" }
}
```

- `mcpServers` lists remote servers by the name that they have in `sbx`.
- `keys` lists keys by the name of their variable.
- `env` holds plain values. rho refuses names that look like keys, such as `*_KEY` and `*_TOKEN`, because Git keeps the history of profiles.

A local server is a library resource, such as `mcp/firecrawl.json`. A profile picks it under `resources`. The file holds one entry in Pi's own format:

```json
{
  "command": "npx",
  "args": ["-y", "firecrawl-mcp@VERSION"],
  "env": { "FIRECRAWL_API_KEY": "${FIRECRAWL_API_KEY}" }
}
```

Other resource types are folders that rho copies. This one is merged into a single file, so it needs its own code. Servers at repo level would need a merge into the workspace's `.pi/mcp.json`, and can come later.

A new file, `~/.config/rho/keys.json`, holds each key's name, placeholder and hosts. It never holds the key. rho doesn't copy it into a sandbox or the wizard's draft.

## Proposed commands

```bash
rho key add FIRECRAWL_API_KEY --host api.firecrawl.dev
rho profile edit research --keys FIRECRAWL_API_KEY --mcp-servers linear
```

- `rho key add` chooses the placeholder and starts `sbx secret set-custom`, which asks for the key.
- `--header` names the request header, if it isn't one that `sbx` replaces by default.
- `rho key list` and `rho key remove` cover these keys as well as model keys.
- The user registers a remote server with `sbx mcp add`. Whether rho gets its own command for this is open.

## Changes to the launch sequence

The numbers are the steps in the [system overview](system-overview.md#launch-sequence).

| Step | Change |
| --- | --- |
| 4 | Also read the project's servers and keys. Stop if a server isn't registered or a key isn't in `keys.json`. |
| 5 | Create the sandbox with `--static-mcp none`. This part is built. |
| 7 | Merge the local servers into Pi's `mcp.json`. |
| 8 | Detach the servers that aren't the project's, and attach the ones that are. Check the result with `sbx inspect`. Allow the hosts of the project's keys. |
| 9 | Pass `env` and the placeholders with `sbx run -e`. |

- If rho can't detach a server, it doesn't start Pi.
- The merge must keep the image's `mcp-gateway` entry. It records what it added, as the merge of `settings.json` does, so that a later launch can remove it.
- `rho launch --prepared` repeats step 8, as it repeats the blocks for model servers.

## What won't work

- **A key in the URL or the body:** `sbx` replaces a placeholder only in request headers.
- **Signed requests, such as AWS:** the client needs the real key to compute the signature.
- **Database passwords:** the connection isn't an HTTP request.
- **Basic authentication, probably:** the client encodes the placeholder, so the proxy can't recognize it.
- **An OAuth login from inside the sandbox:** Pi would store the real token there. Use the gateway for these servers.

A remote MCP server on the gateway can cover some of these, if the service offers one.

## Risks that remain

- Anything in the sandbox can use the project's servers and keys. It can spend money, and act with the user's login.
- A server receives what Pi sends it, which can include code from the workspace.
- The results of a tool are untrusted text, and can contain instructions for Pi.

## Alternatives rejected

- **Local servers on the gateway:** with `sbx mcp add --command`, the server is a process on the host with the user's full permissions. With `--local`, it is a container on the host, and only container images work.
- **Access through `mcp.json`:** Pi can edit it, and the gateway ignores it.
- **Blocking a service in every project that doesn't list its key:** this suits model servers, but blocking `api.github.com` would break ordinary work.
- **Real keys in environment variables:** Pi, its extensions and every package could read them.
- **A key for each sandbox:** the user would enter it again for every worktree and after every reset.

## Test results

Tested on 30 and 31 December 2026, with `sbx` 0.57.0, Pi 1.12.0 and DeepWiki, a public MCP server that needs no key.

| Check | Result |
| --- | --- |
| Pi's connection to the gateway | Works without setup. The image has an `mcp.json` with the gateway's address. |
| Pi calling a tool through the gateway | Passed, with a model on the user's own server |
| Default mode: finding and attaching a server from inside the sandbox | Works, without asking the user |
| `--static-mcp none`: the tools `mcp-find`, `mcp-add` and `mcp-config-set` | Missing, also after a restart |
| `--static-mcp none`: reaching a registered server through `mcp-exec` or `code-mode` | Not possible, also after a restart |
| `sbx mcp load` on such a sandbox | The server works at once, and after a restart. The sandbox still can't attach another. |
| `sbx mcp unload` | The server is gone at once, and after a restart |
| Calling the gateway without Pi and without a token | Works for every attached server |
| Calling a server whose host is blocked for the sandbox | Fails directly, but works through the gateway |

`sbx inspect` shows a mode for each sandbox. It stays `static` for a sandbox created with `none`. It changes to `dynamic` when a server that was named at creation is detached, although the sandbox still can't attach servers. So rho should check the list of servers, not the mode.

### Known only from documentation

- The gateway can hold a key for a header, or an OAuth login.
- After a key for a gateway header changes, `sbx daemon restart` applies it.
- `sbx run -e` sets variables for a session in an existing sandbox.
- The proxy hides a key in responses. It returns a 502 for a response where it can't.
- Pi replaces `${NAME}` in the `env` and `headers` of `mcp.json`.
- Custom secrets are experimental in `sbx`. Docker's documentation doesn't list Pi among the agents that work with the gateway.

## Sources

- [`sbx` MCP gateway](https://docs.docker.com/sandboxes-cli/mcp-gateway/) and [`sbx mcp add`](https://docs.docker.com/reference/cli/sbx/mcp/add/)
- [`sbx` custom secrets](https://docs.docker.com/sandboxes-cli/configuration/credentials/custom-secrets/) and [`sbx secret set-custom`](https://docs.docker.com/reference/cli/sbx/secret/set-custom/)
- [MCP in Pi](https://docs.earendil.com/pi/latest/mcp)
