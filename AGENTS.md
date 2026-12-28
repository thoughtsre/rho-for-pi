# AGENTS.md

## What this is

rho launches the Pi coding agent in a Docker sandbox with per-project skills, extensions, settings and mounts. It is a launcher, not a GUI for Pi. Once a session starts, the user works in Pi's normal terminal interface.

## Status

There is no code yet. The launch test comes first: run Pi in `sbx` by hand on macOS before building the app. It must show that:

- Pi loads a project's own skills and extensions.
- Pi can reach the local model from inside the sandbox.
- A session resumes after its sandbox is deleted and recreated.

If the test fails, revisit the choice of `sbx` before writing code. If it passes, build one thin path end to end: one skill, one profile, one project, launch, delete the sandbox, resume.

## Vocabulary

- **Library:** skill and extension templates, versioned by rho with Git.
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
- The sandbox is Docker's `sbx`, provided the launch test passes. Each project keeps one sandbox and reuses it.
- The only model provider for now is a local LLM server. Don't require a hosted provider or an API key.

## Safety rules

Treat everything inside the sandbox as untrusted, including skill files that Pi can edit.

- Never mount the home folder, `~/.ssh`, `~/.pi/agent` or all of `~/.rho`. From rho's storage, mount only the current project's `agent/` and `sessions/`.
- Never mount a `.git` folder that rho uses on the host. Pi could plant a hook there that runs on the host.
- Never execute library or project-copy content on the host, including install scripts. Install packages inside the sandbox.
- Don't follow symlinks when copying or committing files that the sandbox could have changed.
- For host access, allow only the model server's port, and only for that sandbox.
- Never store API keys. Don't run `/login` inside a sandbox. Have Git ignore `auth.json`.
- Never overwrite a user's file without asking, including existing files in `.pi/`.

## Architecture

Decided:

- Use TypeScript, with a Tauri app later. Build the CLI first.
- Target macOS first. Keep Linux possible by isolating platform code.

Proposed defaults, which can change:

- `packages/core` holds all logic, and `packages/cli` is a thin layer over it.
- `apps/desktop` will hold the Tauri app, which calls the bundled CLI.
- Every command that returns data supports `--json`.
- All `sbx` calls go through one sandbox interface in `core`, with a fake for tests.
- rho's JSON files carry a `schemaVersion` and are validated when read.
- Host storage lives in `~/.rho`. The model server address lives in its `config.json`, and rho writes each project's `models.json` from it at launch.
- `providers` in `config.json` is a map, so that more can be added later.

## Scope of the first version

In scope: library, profiles, projects, one local model server, and launch or resume.

Out of scope: hosted model providers, the Tauri UI, risk scanning, importing arbitrary Git repos, a migration wizard, a skills creator, and other agent harnesses.

## Open decisions

Ask before building anything that depends on one of these.

- Which local model server is used, and whether it runs on the same machine as the sandbox.
- Whether to group a workflow with its extension, scripts, prompts and config as one "pack".
- Whether one folder can have two projects with different profiles.
- How to handle packages such as `node_modules` in a repo shared between macOS and the Linux sandbox.
- The npm package name. `rho` is taken, so use a scoped name, and check for other tools with a `rho` command.

## Working here

- Pi and `sbx` change often. Check their current docs and the installed version before relying on a flag.
- Inside a sandbox, the host is `host.docker.internal`. `sbx` network rules must name `localhost:<port>` instead.
- Deleting a sandbox also deletes its network rules. Restore them when recreating it.
- Create sandboxes with `--skills=off`, so that `sbx`'s shared skills don't mix with rho's.
- Set `contextWindow` in `models.json` to what the server really loads. Pi otherwise assumes 128,000 tokens and compacts too late.
- Pi extensions run on Linux inside the sandbox, so Mac-only extensions may not work.
- Test that a session resumes after its sandbox is deleted.
- Record design decisions and launch test results in `docs/decisions/`.
