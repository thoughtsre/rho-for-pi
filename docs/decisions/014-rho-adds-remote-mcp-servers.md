# ADR-014: rho adds, signs in to and removes remote MCP servers

**Status**: Accepted
**Status history**:
- 2026-12-31 — Accepted. Replaces one rule of [ADR-013](013-profiles-choose-mcp-servers-and-keys.md): that the user registers a server only with `sbx mcp add`.

**Implementation**: `rho mcp add|login|remove`

## Context

ADR-013 left registering a server to `sbx mcp add`, because `rho mcp add` would repeat most of its options. The desktop app changes that. It has to add a server from a form, and it may only run `rho` commands ([ADR-009](009-app-calls-the-bundled-cli.md)).

### Test results

Tested on 31 December 2026 with `sbx` 0.57.0 and a fake key.

| Check | Result |
| --- | --- |
| `sbx secret set mcp:<server>:key` | Asks for the key without showing it. If the user cancels, it exits with an error and stores nothing. |
| `sbx secret ls --json` | Lists the key by that name, without its value |
| `sbx mcp add` with a header that refers to the key | Works, and records where the key is for in a second entry, `mcp:<server>:key:endpoint` |
| `sbx mcp add` with a name that is taken | Replaces the server without asking |
| `sbx mcp rm` | Asks first. It deletes the login, but keeps both entries of the key. |
| `sbx secret rm mcp:<server>:key` | Keeps the second entry |
| Adding a server with the same name again | Uses a key that was left |

## Decision

`rho mcp add`, `login` and `remove` run `sbx` in the user's terminal. `sbx` still holds every key and login, and rho has no list of its own.

- **`add` takes a name, an address and the name of a header.** Any other option of `sbx mcp add` stays there, and rho works with servers that were added that way.
- **The key is asked for first,** so that `sbx` can connect when it adds the server. The header only refers to it.
- **rho refuses** a name that is taken, an address that isn't HTTPS, and one that contains a user name, a password or a key.
- **rho checks the result.** It removes the server again if `sbx` would run it on the Mac, or if it is at another host than the address said.
- **`remove` deletes the key too,** so that a later server with the same name can't get it. It first names the profiles and projects that list the server.
- **All three need a terminal.** Without one, rho prints the `sbx` commands. The wizard has none of them.

The other rules of ADR-013 stay the same.

## Rationale

### Why this approach

rho already handles service keys this way. Three arguments cover servers that need nothing, an OAuth login or a key in a header, so rho doesn't have to follow every change of `sbx mcp add`.

The check of the result matters because `sbx` also accepts the address of a description. That can name a program to run on the Mac, or another server, which would then get the key.

### Alternatives considered

- **Show the `sbx` command in the app, to copy** — the user has to do the work, and nothing checks the result.
- **Let the app run `sbx`** — breaks ADR-009, and repeats rho's rules in the app.
- **Pass on every option of `sbx mcp add`** — these change often, and some run programs on the Mac.

## Consequences

- A server that needs a client ID, scopes or its own OAuth settings still needs `sbx mcp add`.
- `rho mcp add` depends on how `sbx` names the keys of servers. If that changes, a removed server could leave its key.
- rho can't find a key in the path of an address. Then `sbx mcp inspect` shows it.
- To change a server's address or header, the user removes it and adds it again.
