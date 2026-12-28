# ADR-004: One project per repo, one sandbox per worktree

**Status**: Accepted. Mounting the main `.git` and the shared `agent/` folder is superseded by [ADR-005](005-mount-only-the-workspace.md).
**Status history**:
- 2026-12-28 — Accepted
- 2026-12-28 — Partly superseded by ADR-005

**Implementation**: `rho init` and `rho launch`

## Context

The original design tied a project to one folder and gave it one sandbox. A Git worktree is a separate folder, so each one would have needed its own project, with its own copy of the skills and settings.

## Decision

A project belongs to a repo and covers all its worktrees. Each worktree gets its own sandbox. Git is encouraged but not required: a plain folder can be a project too, with one workspace and one sandbox. This replaces the rule in [ADR-003](003-sbx-as-the-sandbox.md) that each project keeps one sandbox.

### How things are identified

| Thing | In a Git repo | In a plain folder |
| --- | --- | --- |
| Project | The repo, from `git rev-parse --git-common-dir`, which is the same in every worktree | The folder where `rho init` ran |
| Workspace | The worktree's top folder, from `git rev-parse --show-toplevel` | The same folder |

A sandbox is identified by its project and workspace together. Its name is built from the project ID and a short hash of the workspace path.

- Paths are made absolute and symlinks are resolved before comparing them.
- From a subfolder of a plain folder, rho uses the nearest parent folder that has a project.
- A repo or plain folder has one project, so it uses one profile at a time.

## Rationale

### Why one folder per project falls short

Skills and settings would be copied for every worktree and then drift apart, although the work belongs to one repo.

### Why this approach

Worktrees exist so that work can happen side by side. A sandbox's mounts are set when it's created, so separate sandboxes let worktrees come and go without disturbing each other.

### Test results

Tested on 28 December 2026 with `sbx` 0.57.0 and Pi 1.12.0:

- Git fails in a worktree's sandbox unless the main repo's `.git` is mounted too. With it mounted, status and commits work.
- Two worktrees can share one `sessions/` folder. `--continue` picked the right session in each.
- `git worktree prune` in one sandbox disconnected another worktree on the host, because that worktree's folder wasn't visible inside. A placeholder `.git` file at the same path inside the sandbox prevented this.

### Alternatives considered

- **One project per worktree** — keeps the original rule, but duplicates every copy.
- **One sandbox shared by all worktrees** — uses fewer resources, but has to be recreated whenever a worktree is added.
- **Lock worktrees with `git worktree lock`** — is meant to prevent pruning, but changes the state of the user's repo.

## Consequences

- Several sessions can run at once in one project. They share the mounted `agent/` folder, so a skill edited in one session changes for all of them.
- rho mounts the main `.git` writable for a linked worktree. Pi can then change the repo's hooks and branches from any worktree.
- rho creates placeholders for the other worktrees at each launch. A worktree added while a session is running isn't protected until the next launch.
- Repo-level skills reach a worktree only when they are committed on its branch.
- Moving a worktree changes its identity. It gets a new sandbox, and its earlier sessions stay linked to the old path.
- Deleting a worktree leaves its sandbox behind, so rho needs a command to clean these up.
- In a plain folder, nothing versions the user's files or the repo-level copies in `.pi/`. rho doesn't run `git init` for the user.
- Running `git init` in a plain folder later keeps the same project, because its path doesn't change.
- Different repos use separate projects. A second repo that Pi only needs to access can be an extra mount.
