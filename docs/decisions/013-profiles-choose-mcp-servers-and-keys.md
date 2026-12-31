# ADR-013: Profiles choose MCP servers and service keys

**Status**: Accepted, partly superseded by [014](014-rho-adds-remote-mcp-servers.md)
**Status history**:
- 2026-12-31 — Accepted. Number 012 is reserved for [subscription logins](https://github.com/thoughtsre/rho-for-pi/issues/1).
- 2026-12-31 — [ADR-014](014-rho-adds-remote-mcp-servers.md) lets rho register servers too.

**Implementation**: built in the CLI, in [issue #3](https://github.com/thoughtsre/rho-for-pi/issues/3). The app is [issue #4](https://github.com/thoughtsre/rho-for-pi/issues/4), and isn't built yet.

## Context

A profile can choose models, but not MCP servers or keys for services such as Firecrawl or Notion. [MCP servers and service keys](../architecture/mcp-and-service-keys.md) has the design. It left five questions open: how strictly to protect a key, where remote servers are defined, what to do with older sandboxes, what the wizard may change, and whether local servers can be repo-level.

### Test results

Tested on 31 December 2026 with `sbx` 0.57.0, Pi 1.12.0 and fake keys.

**Keys, through the proxy:**

| Check | Result |
| --- | --- |
| Placeholder passed with `sbx run -e` to an existing sandbox | Works, and the variable is gone in the next session |
| A sandbox without the placeholder | Reaches the service, but never gets the key. The placeholder isn't anywhere in the sandbox. |
| `Authorization: Bearer`, Basic authentication, and a header named with `--header` | The key is added in all three |
| Placeholder in another header | The proxy refuses the request with a 403 |
| Placeholder in the URL or the body | Sent as it is, without the key |
| `--host '*.example.com'` | Covers subdomains, but not `example.com` itself |
| `--host '*'` or `'*.com'` | `sbx` accepts both |
| `--env` on a global secret | Sets the variable in every new sandbox |
| Streamed replies that repeat the key | Arrive as a stream, with the placeholder in place of the key |
| Replies compressed with Brotli or deflate | The proxy answers with a 502. Gzip works. |
| A key shorter than 8 characters | `sbx` refuses it |
| A block for one host next to an allowed wildcard | The block wins, in either order |

**Remote servers, through the gateway:**

| Check | Result |
| --- | --- |
| A key in a header | Works. The key isn't in the sandbox. |
| A server that repeats its key in a reply | **The gateway doesn't hide it**, so the sandbox sees the key |
| A changed key | Used after `sbx mcp load` runs again, or the sandbox restarts. The daemon needs no restart. |
| Notion, with an OAuth login | Tools and a call work. The token isn't in the sandbox, and another sandbox can't call the server. |
| `sbx mcp load` and `unload` on a stopped sandbox | Both work |
| Removing a server from `sbx` while it is attached | It stays attached, and still works |

**Local servers, in the sandbox:**

| Check | Result |
| --- | --- |
| A pinned package with `npx` | Works, and its requests go through the proxy |
| A `${NAME}` that isn't set | Pi reports that server as failed and names the variable. Other servers still work. |
| `${NAME:-default}` | Not supported. The server gets the text as it is. |

## Decision

A profile lists remote MCP servers, keys and plain variables. It picks local MCP servers from the library. `rho init` copies all of this to the project, and each launch enforces it from the host.

### Keys

- `rho key add` records a key's variable, hosts and placeholder in `keys.json`. `sbx` asks for the key and holds it.
- The placeholder is random. A launch passes it only to a project that lists the key. rho doesn't block the service elsewhere.
- rho never uses `sbx secret set-custom --env`.
- rho refuses a host pattern as wide as `*` or `*.com`.
- rho refuses a key for a model server that needs one, such as `api.openai.com`. [ADR-011](011-profiles-choose-models.md) covers those, and its block wins over any key's host.

### Remote servers

- The user registers a server only with `sbx mcp add`. `rho mcp list` shows them, and changes nothing.
- A launch detaches every server that isn't the project's, and attaches the others. It then reads the list again, and doesn't start Pi if the list is wrong.
- rho compares what is attached, not what is registered, because a removed server stays attached.
- rho refuses a server that `sbx` runs on the Mac, because nothing from a project may run on the host.

### Older sandboxes

rho 0.1.2 and earlier made sandboxes in the open mode, where code inside can attach any registered server. If any server is registered, a launch stops at such a sandbox and says to run `rho sandbox reset`.

### The wizard

Pi may put known keys and servers in a profile, and the review shows them first. rho refuses a draft with an unknown one. Pi can't add a key, choose its hosts or register a server. The wizard's sandbox gets no servers and no placeholders.

### Local servers

- A local server is a library resource, one JSON file in Pi's format. rho merges it into Pi's `mcp.json`.
- A package needs an exact version, as Pi packages do.
- Local servers can't be repo-level in this version.

### Applying a profile again

An update adds the profile's keys, servers and variables to the project's. A reset replaces them. This is how packages and settings work.

## Rationale

### Why this approach

Blocking suits model servers, because a project either uses one or doesn't. A service such as `api.github.com` is also used without a key, so blocking it would break ordinary work.

`sbx` already registers servers, signs in and shows their state. A second list in rho could disagree with it.

Refusing an open sandbox is strict, because a reset deletes its sessions. But there any code can use every login that `sbx` has for a server, without asking.

### Alternatives considered

- **Block each service in projects that don't list its key** — breaks projects that use the service without a key.
- **A key for each sandbox** — the user would enter it again for every worktree and after every reset.
- **`rho mcp add`** — would repeat most options of `sbx mcp add`, which change often.
- **Only warn about an open sandbox** — leaves every registered server usable there.
- **Repo-level local servers** — need a merge into the workspace's `.pi/mcp.json`, which the user or their team may edit too.

## Consequences

- A sandbox that saved a placeholder can use the key until the user replaces it, even after the project drops the key.
- Anything in a sandbox can use the project's keys and servers. It can spend money, and act with the user's login.
- The user has to trust a remote server not to repeat its key.
- After the user registers a first MCP server, sandboxes from rho 0.1.2 or earlier don't launch until they are reset.
- Code in a sandbox can sign the user out of an attached OAuth server, because the gateway offers a tool for that.
- `gh` and Git over HTTPS could use a key for `github.com`, because Basic authentication works. This hasn't been tried with GitHub.
- Custom secrets are experimental in `sbx`, so they may change.
