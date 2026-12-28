# ADR-005: Mount only the workspace

**Status**: Accepted
**Status history**:
- 2026-12-28 — Accepted

**Implementation**: `rho init` and `rho launch`

## Context

The launch test mounted three folders: the workspace, and Pi's `agent/` and `sessions/` folders from rho's storage. Every mounted folder is one that Pi can read and change on the host.

## Decision

Mount the workspace and no other host folder. Copy anything else Pi needs into the sandbox with `sbx cp`.

## Rationale

### Why mounting Pi's folders falls short

Pi could change rho's own files on the host. Replacing Pi's agent folder also bypassed the settings in Docker's image, so rho had to restore project trust itself.

### Why this approach

The sandbox can affect one folder, which the user chose. Copies go one way, so nothing Pi does to them reaches the host. The image's own settings and guidance for Pi stay in use.

### Alternatives considered

- **Mount `agent/` and `sessions/` too** — keeps sessions on the host, but exposes rho's storage to Pi.
- **Mount them read-only** — protects the host, but Pi needs to write to both.

## Consequences

- Sessions live inside the sandbox. They last as long as the sandbox does, and **deleting the sandbox deletes them**.
- Changes Pi makes to a copied file stay in the sandbox and are lost with it.
- rho refuses to reuse a sandbox that has anything else mounted.
- Git doesn't work in a linked worktree, because its main `.git` is outside the workspace. This replaces the mount described in [ADR-004](004-project-per-repo-sandbox-per-worktree.md). rho warns about it at launch.
- Extra mounts for a project need a new decision.
