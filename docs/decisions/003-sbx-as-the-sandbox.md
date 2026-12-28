# ADR-003: Use Docker's sbx as the sandbox

**Status**: Accepted. The rule of one sandbox per project is superseded by [ADR-004](004-project-per-repo-sandbox-per-worktree.md), and the mounts by [ADR-005](005-mount-only-the-workspace.md).
**Status history**:
- 2026-12-28 — Accepted (launch test passed)
- 2026-12-28 — Partly superseded by ADR-004 and ADR-005

**Implementation**: none yet

## Context

Pi has no approval step before tool calls, and its extensions run with the full permissions of whoever started Pi. rho needs to keep that away from the host.

Docker's `sbx` was the preferred sandbox, but nobody had tested it with a project's own skills, extensions and model server. The [launch test](../setup/launch-test.md) was the condition for choosing it.

## Decision

Run Pi in a Docker `sbx` sandbox. Each project keeps one sandbox and reuses it.

## Rationale

### Test results

Tested on 28 December 2026 with `sbx` 0.57.0, Pi 1.12.0 from Docker's `sbx/pi` image, and macOS 26.5.2. The model server ran on another machine, reached through Tailscale over HTTPS.

| Check | Result |
| --- | --- |
| The sandbox reaches the model server | Passed. Refused until its network rule was added. |
| Pi opens in the terminal and answers | Passed |
| The model reads and edits files through Pi | Passed |
| User-level skill and extension load | Passed |
| Repo-level skill loads | Passed, but only once project trust was granted |
| An extension with an npm dependency installs and loads | Passed |
| The host's `~/.pi` stays private | Passed. Not visible, and its files were unchanged. |
| Sessions are saved on the host | Passed |
| A session resumes after the sandbox is deleted and recreated | Passed |
| A blocked site is refused, and can be allowed for one sandbox only | Passed |

Creating a sandbox took about five seconds once the image was downloaded.

### Findings that affect the design

- **Project trust:** Docker's image trusts project files through a settings file in its default agent folder. Setting `PI_CODING_AGENT_DIR` bypasses that file. In one-shot mode, Pi then ignored the repo-level skill without a warning. Setting `defaultProjectTrust` to `always` in the project's own `settings.json` fixed it.
- **Other image files:** the same change bypasses the image's `AGENTS.md`, which describes the sandbox to Pi, and its `mcp.json`.
- **Network:** the machine-wide `sbx` policy applies to every sandbox. On the test machine it already allowed 196 destinations, including AI services and package registries. Rules for one sandbox add to that list.
- **Deleted rules:** deleting a sandbox deletes its network rules, so they must be added again.
- **Generated files:** Pi creates `auth.json` and `models-store.json` in the agent folder.

### Alternatives considered

- **Run Pi directly on the host** — simplest, but gives Pi and its extensions the user's full access.
- **Plain Docker** — documented by Pi, but gives weaker isolation and passes API keys into the container.

## Consequences

- Users need a Docker sign-in and, on macOS, Apple silicon.
- `sbx` changes often. All calls go through one interface in core, so that changes affect one place.
- rho writes the project trust setting. Trusting project files is acceptable because they run inside the sandbox.
- The first version accepts the machine-wide network policy as it is. A sandbox can therefore reach more than the model server. Tightening this is deferred.
- Mounts were enough for the test. If a file is needed inside the sandbox but shouldn't be mounted, rho can copy it in with `sbx cp`.
