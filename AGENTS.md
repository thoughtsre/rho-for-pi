# AGENTS.md

## Project overview

rho launches the Pi coding agent in a Docker sandbox with per-project skills, extensions, settings and mounts. It is a launcher, not a GUI for Pi. Once a session starts, the user works in Pi's normal terminal interface.

## Status

There is no code yet. The [launch test](docs/setup/launch-test.md) passed on 28 December 2026, so `sbx` is confirmed as the sandbox.

The next step is one thin path end to end: one skill, one profile, one project, launch, delete the sandbox, resume.

## Documentation structure

Docs describe the intended system and may be ahead of the code. An ADR's status shows whether the code has caught up.

- `docs/architecture/` — how the system is designed to work
  - [system-overview.md](docs/architecture/system-overview.md) — components, storage, launch sequence and trust boundary
  - [key-concepts.md](docs/architecture/key-concepts.md) — vocabulary
  - [tech-stack.md](docs/architecture/tech-stack.md) — technology choices
- `docs/specs/` — formats and interfaces
  - [file-formats.md](docs/specs/file-formats.md) — `config.json`, profiles, `project.json` and `models.json`
  - [cli.md](docs/specs/cli.md) — commands
- `docs/decisions/` — ADRs
  - [001](docs/decisions/001-project-copies-are-forks.md) — [Accepted] project copies never sync with their templates
  - [002](docs/decisions/002-typescript-cli-before-tauri.md) — [Accepted] TypeScript CLI first, Tauri app later
  - [003](docs/decisions/003-sbx-as-the-sandbox.md) — [Accepted] Pi runs in Docker's `sbx`, with one sandbox per project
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
- **Project:** a forked copy of a profile applied to real folders, plus its mounts and past sessions.
- **Session:** one Pi run in a sandbox, new or resumed.

## Product rules

These are settled. Don't change them without asking.

- A project's copy is a fork. Never sync it with its template in either direction. Don't build drift checks, update prompts or a "push back to template" feature.
- User-level skills exist only in rho's storage and the sandbox. Never write to the host's `~/.pi/agent`.
- Repo-level skills are copied into the project repo's `.pi/` folder and versioned by that repo's own Git.
- rho versions library items, profiles, and each project's user-level copies and settings with Git.
- rho ships empty: no bundled skills, extensions or profiles.
- Each project keeps one sandbox and reuses it.
- The only model provider for now is an OpenAI-compatible endpoint that the user runs. Don't tie rho to a particular server, and don't require a hosted provider or an API key.

## Safety rules

Treat everything inside the sandbox as untrusted, including skill files that Pi can edit. The reasons are in the [system overview](docs/architecture/system-overview.md#trust-boundary).

- Never mount the home folder, `~/.config`, `~/.ssh`, `~/.pi/agent` or all of `~/.config/rho`. From rho's storage, mount only the current project's `agent/` and `sessions/`.
- Never mount a `.git` folder that rho uses on the host.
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
- Pi loads a repo's `.pi/` files only after project trust is granted. Set `defaultProjectTrust` to `always` in the project's `agent/settings.json`, because our agent folder bypasses the image's own setting.
- Pin Pi packages to exact versions.
- Pi extensions run on Linux inside the sandbox, so Mac-only extensions may not work.
- Test that a session resumes after its sandbox is deleted.

## Build and test

Not set up yet. The tools are listed in the [requirements](docs/setup/requirements.md#to-develop-rho). Add the real commands here once they exist.

- Use npm, and the Node version in `.nvmrc`.
- Pin every dependency to an exact version that is more than 14 days old. `.npmrc` enforces this, so don't override or weaken it without asking. See the [dependency rules](docs/setup/requirements.md#dependency-rules).
- Commit `package-lock.json`, and install with `npm ci`.

## Scope of the first version

In scope: library, profiles, projects, one model server, and launch or resume.

Out of scope: hosted model providers, the Tauri UI, risk scanning, importing arbitrary Git repos, a migration wizard, a skills creator, and other agent harnesses.

## Deferred decisions

Ask before building anything that depends on one of these. Remove an item once it is designed.

- **Tighter network access:** the machine-wide `sbx` policy lets sandboxes reach more than the model server. The first version accepts this. How to restrict it is undecided.
- **Copying files into the sandbox:** mounts are enough so far. Which files rho should copy in instead, such as the image's own Pi guidance, is undecided.
- **Moving the model server:** an existing sandbox keeps its old network rule. How rho replaces it is undecided.
- **Packs:** whether to group a workflow with its extension, scripts, prompts and config.
- **Several profiles per folder:** whether one folder can have two projects.
- **Shared repo folders:** how to handle packages such as `node_modules` in a repo used by both macOS and the Linux sandbox.
- **Package name:** `rho` is taken on npm. Use a scoped name, and check for other tools with a `rho` command.
