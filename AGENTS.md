# AGENTS.md

## Project overview

rho launches the Pi coding agent in a Docker sandbox with per-project skills, extensions and settings. The sandbox can see one folder on the host and nothing else. rho is a launcher, not a GUI for Pi. Once a session starts, the user works in Pi's normal terminal interface.

## Status

These commands are built:

- `rho init` makes the current repo or plain folder a project and creates its sandbox.
- `rho launch [project] [-- <pi options>]` copies the project's skills and extensions into the sandbox and runs Pi, with only the workspace mounted. `--interactive` chooses the project from a list.
- `rho project list` lists projects.

The user creates `~/.config/rho/models.json`, and fills each project's `skills/` and `extensions/` by hand.

Nothing else is built yet: no library, profiles, versioning of project folders, or other commands.

## Documentation structure

Docs describe the intended system and may be ahead of the code. An ADR's status shows whether the code has caught up.

- `docs/architecture/` — how the system is designed to work
  - [system-overview.md](docs/architecture/system-overview.md) — components, storage, launch sequence and trust boundary
  - [key-concepts.md](docs/architecture/key-concepts.md) — vocabulary
  - [tech-stack.md](docs/architecture/tech-stack.md) — technology choices
- `docs/specs/` — formats and interfaces
  - [file-formats.md](docs/specs/file-formats.md) — `models.json`, profiles and `project.json`
  - [cli.md](docs/specs/cli.md) — commands
- `docs/decisions/` — ADRs
  - [001](docs/decisions/001-project-copies-are-forks.md) — [Accepted] project copies never sync with their templates
  - [002](docs/decisions/002-typescript-cli-before-tauri.md) — [Accepted] TypeScript CLI first, Tauri app later
  - [003](docs/decisions/003-sbx-as-the-sandbox.md) — [Accepted] Pi runs in Docker's `sbx`
  - [004](docs/decisions/004-project-per-repo-sandbox-per-worktree.md) — [Accepted] one project per repo, one sandbox per worktree
  - [005](docs/decisions/005-mount-only-the-workspace.md) — [Accepted] mount only the workspace, and copy in everything else
- `docs/setup/` — runbooks
  - [requirements.md](docs/setup/requirements.md) — what to install to run and develop rho
  - [launch-test.md](docs/setup/launch-test.md) — manual test of Pi in `sbx`

Add other folders only when there is real content for them.

### Documentation rules

- Write an ADR for any decision that is expensive to reverse. Put it in the same PR as the doc changes it causes.
- Don't merge an ADR while it has open questions.
- Once an ADR is merged, change only its status, status history and implementation fields. To change the decision, write a new ADR.
- Update this index and the ADR status tags in the same PR as the change.

## Key concepts

- **Library:** skill and extension templates.
- **Profile:** a template that picks library items and settings for a kind of work.
- **Project:** a forked copy of a profile applied to one repo or plain folder, plus its past sessions.
- **Workspace:** the folder a session works in. It is the repo, one of its worktrees, or a plain folder.
- **Session:** one Pi run in a sandbox, new or resumed.

## Product rules

These are settled. Don't change them without asking.

- A project's copy is a fork. Never sync it with its template in either direction. Don't build drift checks, update prompts or a "push back to template" feature.
- User-level skills exist only in rho's storage and the sandbox. Never write to the host's `~/.pi/agent`.
- Repo-level skills are copied into the repo's or folder's own `.pi/`. rho doesn't version them. In a repo, that repo's own Git does.
- rho versions library items, profiles, and each project's user-level copies and settings with Git.
- rho ships empty: no bundled skills, extensions or profiles.
- A project works in a Git repo or a plain folder, such as one for research. Git is encouraged, but never require it or run `git init` for the user.
- In a Git repo, one project covers all the worktrees. Each worktree keeps its own sandbox and reuses it, so identify a sandbox by project and workspace together.
- The only model provider for now is an OpenAI-compatible endpoint that the user runs. Don't tie rho to a particular server, and don't require a hosted provider or an API key.

## Safety rules

Treat everything inside the sandbox as untrusted, including skill files that Pi can edit. The reasons are in the [system overview](docs/architecture/system-overview.md#trust-boundary).

- Mount the workspace and no other host folder. Copy anything else into the sandbox with `sbx cp`.
- Refuse a workspace that contains, or is inside, `~/.ssh`, `~/.pi` or `~/.config/rho`. This rules out the home folder too.
- Never copy files out of the sandbox to the host without treating them as untrusted.
- Never execute library or project-copy content on the host, including install scripts. Install packages inside the sandbox.
- Don't follow symlinks when copying or committing files that the sandbox could have changed.
- For model access, add a rule for only the model server's host and port, and only for that sandbox. Never widen the machine-wide `sbx` policy.
- Never store API keys. Don't run `/login` inside a sandbox. Have Git ignore `auth.json`.
- Never overwrite a user's file without asking, including existing files in `.pi/`.

## Working here

- Pi and `sbx` change often. Check their current docs and the installed version before relying on a flag.
- For a server on the host's `localhost`, Pi must use `host.docker.internal`, but the `sbx` network rule must name `localhost:<port>`.
- Deleting a sandbox also deletes its network rules. Restore them when recreating it.
- Create sandboxes with `--skills=off`, so that `sbx`'s shared skills don't mix with rho's.
- Pi loads a repo's `.pi/` files only after project trust is granted. Docker's image grants it in `~/.pi/agent/settings.json` inside the sandbox, so don't replace that file or that folder.
- Always pass `--model` to Pi. The image sets a placeholder Anthropic key, which can make hosted models look available.
- Pin Pi packages to exact versions, and the Pi image to a digest. Never use `latest`.
- Pi extensions run on Linux inside the sandbox, so Mac-only extensions may not work.
- Deleting a sandbox deletes its sessions.

## Build and test

| Command | What it does |
| --- | --- |
| `npm ci` | Install dependencies |
| `npm run check` | Run every check below, then build. Do this before committing. |
| `npm run lint` | Check formatting and lint rules |
| `npm run format` | Fix formatting and safe lint errors |
| `npm run typecheck` | Check types |
| `npm test` | Run tests |
| `npm run build` | Compile to `dist/` |
| `node src/cli/main.ts` | Run the CLI without building |

- Use npm, and the Node version in `.nvmrc`.
- Pin every dependency to an exact version that is more than 14 days old. `.npmrc` enforces this, so don't override or weaken it without asking. See the [dependency rules](docs/setup/requirements.md#dependency-rules).
- Commit `package-lock.json`, and install with `npm ci`.
- `src/core` can't import from `src/cli` or use `console`. Biome enforces both.
- Use `.ts` extensions in relative imports, so that Node can run the source directly.
- Put tests next to the code, as `<name>.test.ts`.

## Scope of the first version

In scope: library, profiles, projects, one model server, and launch or resume.

Out of scope: hosted model providers, the Tauri UI, risk scanning, importing arbitrary Git repos, a migration wizard, a skills creator, and other agent harnesses.

## Deferred decisions

Ask before building anything that depends on one of these. Remove an item once it is designed.

- **Tighter network access:** the machine-wide `sbx` policy lets sandboxes reach more than the model server. The first version accepts this. How to restrict it is undecided.
- **Keeping sessions:** whether rho should copy sessions to the host, so that they outlast the sandbox.
- **Git in linked worktrees:** Git doesn't work there, because the main `.git` isn't mounted. If it is ever mounted, `git worktree prune` can disconnect other worktrees. See ADR-004.
- **Returning skill edits:** whether changes Pi makes to a copied skill should reach the project's fork.
- **Moving the model server:** an existing sandbox keeps its old network rule. How rho replaces it is undecided.
- **Packs:** whether to group a workflow with its extension, scripts, prompts and config.
- **Shared repo folders:** how to handle packages such as `node_modules` in a repo used by both macOS and the Linux sandbox.
- **Package name:** `rho` is taken on npm. Use a scoped name, and check for other tools with a `rho` command.
