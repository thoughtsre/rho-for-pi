# ADR-007: A profile can be applied again, on request

**Status**: Accepted
**Status history**:
- 2026-12-28 — Accepted. Partly supersedes [ADR-001](001-project-copies-are-forks.md).

**Implementation**: `rho init`

## Context

[ADR-001](001-project-copies-are-forks.md) says that nothing reaches a project from its profile after the project is created. A project that already existed could therefore never get a profile, and a fix to a skill had to be repeated by hand in every project.

## Decision

Running `rho init` on an existing project applies a profile to it. rho asks whether to update or reset the project.

| | Update | Reset |
| --- | --- | --- |
| Resources in the profile | Added, or replaced if different | Same |
| Other resources in the project | Kept | Removed |
| Packages and settings | Merged, and the profile wins | Replaced by the profile's |
| Sandbox and sessions | Kept | Kept |
| Files in the workspace's `.pi/` | Added. rho asks before overwriting. | Same |

This is the only way a template reaches an existing project. The rest of ADR-001 still applies:

- Nothing happens unless the user runs the command.
- rho has no drift checks and no update prompts.
- Nothing is copied from a project back to the library.

## Rationale

### Why never applying again falls short

The user would have to delete the project to change its profile, or copy files by hand.

### Why this approach

The user decides when a project changes, so it still keeps working the way it was set up. rho commits the project's folder to Git before and after, so edits made by hand can be recovered.

### Alternatives considered

- **Merge changes file by file** — keeps hand edits, but needs conflict handling.
- **Only reset** — is simpler, but removes resources that the user added to the project.
- **Tell the user when a profile has changed** — makes updates easier to notice, but is the drift check that ADR-001 rules out.

## Consequences

- An update replaces hand edits to resources that are also in the profile. They stay in the project's Git history.
- A resource removed from a profile stays in a project after an update. A reset removes it.
- Repo-level files are never deleted, so a reset can leave old ones in `.pi/`.
- `profile` in `project.json` names the last profile applied. `rho init --update` and `--reset` use it when no profile is given.
