# AGENTS.md

## Project overview

rho launches the Pi coding agent in a Docker sandbox with per-project skills, extensions and settings. The sandbox can see one folder on the host and nothing else. It has a CLI and a macOS app. rho is a launcher, not a GUI for Pi. Once a session starts, the user works in Pi's normal terminal interface.

## Status

These commands are built:

- `rho resource add|list|remove` manages the library.
- `rho profile create|edit|list|show|remove` manages profiles, which pick resources from the library.
- `rho init` makes the current repo or plain folder a project and creates its sandbox. On an existing project, it applies a profile again.
- `rho launch [project] [-- <pi options>]` copies the project's resources and settings into the sandbox and runs Pi, with only the workspace mounted. `--interactive` chooses the project from a list. `--prepare` and `--prepared` split it in two for the app.
- `rho resume [session]` continues an earlier session of the current workspace, and `rho sessions` lists them.
- `rho project list` lists projects. `rho project show|remove` acts on the current folder's project, or on one given by ID. `rho project move` follows a moved folder.
- `rho sandbox list|prune` covers every project's sandboxes. `rho sandbox reset|remove` acts on the current workspace's, or on one given by name.
- `rho model add|list|remove` manages the models in `~/.config/rho/models.json`. With `--key`, a provider can need an API key, which `sbx` holds. The user can also edit that file by hand. `rho model probe` shows what a server offers.
- `rho key add|list|set|remove` manages the API keys that `sbx` holds, for models and for other services. A profile lists the ones that its projects may use.
- `rho mcp add|list|login|remove` manages the remote MCP servers in `sbx`, which holds their keys and logins.
- `rho wizard` lets Pi change the library, profiles and `models.json` on a draft in its own sandbox. The user reviews the changes before rho saves them. With `--review-later`, `rho wizard status|review|save|discard|finish` do that afterwards.
- `rho doctor` checks the machine, `sbx` and the model servers, including from the current workspace's sandbox. It only reports.
- Commands that delete or overwrite have `--preview` and `--approve <id>`, for the app's dialogs.

The macOS app in `apps/desktop` has a screen for each of these, and a panel in the menu bar. It calls the CLI for everything. It opens Pi in iTerm or Terminal. It also opens `rho key add|set|remove` and `rho mcp add|login|remove` there, because `sbx` asks for the key or login.

## Documentation structure

Docs describe the intended system and may be ahead of the code. An ADR's status shows whether the code has caught up.

- `docs/architecture/` — how the system is designed to work
  - [system-overview.md](docs/architecture/system-overview.md) — components, storage, launch sequence and trust boundary
  - [key-concepts.md](docs/architecture/key-concepts.md) — vocabulary
  - [tech-stack.md](docs/architecture/tech-stack.md) — technology choices
  - [mcp-and-service-keys.md](docs/architecture/mcp-and-service-keys.md) — MCP servers, and API keys for other services
- `docs/specs/` — formats and interfaces
  - [file-formats.md](docs/specs/file-formats.md) — `models.json`, `keys.json`, use-cases, profiles and `project.json`
  - [cli.md](docs/specs/cli.md) — commands
- `docs/decisions/` — ADRs
  - [001](docs/decisions/001-project-copies-are-forks.md) — [Accepted, partly superseded by 007] project copies never sync with their templates
  - [002](docs/decisions/002-typescript-cli-before-tauri.md) — [Accepted] TypeScript CLI first, then the Tauri app
  - [003](docs/decisions/003-sbx-as-the-sandbox.md) — [Accepted] Pi runs in Docker's `sbx`
  - [004](docs/decisions/004-project-per-repo-sandbox-per-worktree.md) — [Accepted] one project per repo, one sandbox per worktree
  - [005](docs/decisions/005-mount-only-the-workspace.md) — [Accepted] mount only the workspace, and copy in everything else
  - [006](docs/decisions/006-library-of-resources-by-use-case.md) — [Accepted] the library holds resources, grouped by use-case
  - [007](docs/decisions/007-reapply-a-profile-on-request.md) — [Accepted] a profile can be applied to a project again, on request
  - [008](docs/decisions/008-wizard-works-on-a-draft.md) — [Accepted] Pi changes rho's settings on a draft, which the user reviews
  - [009](docs/decisions/009-app-calls-the-bundled-cli.md) — [Accepted] the desktop app calls the bundled CLI, with previews and approvals
  - [010](docs/decisions/010-review-the-draft-later.md) — [Accepted] the wizard's changes can be reviewed after its terminal closes
  - [011](docs/decisions/011-profiles-choose-models.md) — [Accepted] profiles choose models, and `sbx` holds the API keys
  - [012](docs/decisions/012-chatgpt-plan-logins.md) — [Proposed] a project can use a ChatGPT plan through a login that `sbx` holds
  - [013](docs/decisions/013-profiles-choose-mcp-servers-and-keys.md) — [Accepted, partly superseded by 014] profiles choose MCP servers and keys for other services
  - [014](docs/decisions/014-rho-adds-remote-mcp-servers.md) — [Accepted] rho adds, signs in to and removes remote MCP servers
- `docs/setup/` — runbooks
  - [requirements.md](docs/setup/requirements.md) — what to install to run and develop rho
  - [releasing.md](docs/setup/releasing.md) — how users install rho, and how to release a version
  - [launch-test.md](docs/setup/launch-test.md) — manual test of Pi in `sbx`

Add other folders only when there is real content for them.

### Documentation rules

- Write an ADR for any decision that is expensive to reverse. Put it in the same PR as the doc changes it causes.
- Don't merge an ADR while it has open questions.
- Once an ADR is merged, change only its status, status history and implementation fields. To change the decision, write a new ADR.
- Update this index and the ADR status tags in the same PR as the change.

## Key concepts

- **Resource:** anything a profile can pick: a skill, extension, prompt, agent, workflow, script, local MCP server or package.
- **Library:** the user's resources, grouped by use-case, such as `coding`.
- **Profile:** a template that picks resources and Pi settings for a kind of work.
- **Project:** a forked copy of a profile applied to one repo or plain folder, plus its past sessions.
- **Workspace:** the folder a session works in. It is the repo, one of its worktrees, or a plain folder.
- **Session:** one Pi run in a sandbox, new or resumed.

## Product rules

These are settled. Don't change them without asking.

- A project's copy is a fork. A profile reaches an existing project only when the user runs `rho init` on it. Don't build drift checks, update prompts or a "push back to template" feature.
- User-level resources exist only in rho's storage and the sandbox. Never write to the host's `~/.pi/agent`.
- Repo-level resources are copied into the repo's or folder's own `.pi/`. rho doesn't version them. In a repo, that repo's own Git does.
- rho versions the library, profiles, and each project's user-level copies and settings with Git.
- rho ships empty: no bundled resources or profiles.
- A project works in a Git repo or a plain folder, such as one for research. Git is encouraged, but never require it or run `git init` for the user.
- In a Git repo, one project covers all the worktrees. Each worktree keeps its own sandbox and reuses it, so identify a sandbox by project and workspace together.
- A model provider is an OpenAI-compatible endpoint, which the user runs or which is hosted. Don't tie rho to a particular server, and don't require a hosted provider or an API key.
- A project gets a model that needs an API key only if its profile listed it. Without a list, it gets every model that needs no key.
- A project gets a service key or a remote MCP server only if its profile listed it.

## Safety rules

Treat everything inside the sandbox as untrusted, including skill files that Pi can edit. The reasons are in the [system overview](docs/architecture/system-overview.md#trust-boundary).

- Mount the workspace and no other host folder. Copy anything else into the sandbox with `sbx cp`.
- Refuse a workspace that contains, or is inside, `~/.ssh`, `~/.pi` or `~/.config/rho`. This rules out the home folder too.
- Never copy files out of the sandbox to the host without treating them as untrusted.
- Read the wizard's draft only after its sandbox is deleted. Check a private copy, and save only what the user approved. Never run Git in the draft.
- Never execute library or project-copy content on the host, including install scripts. Install packages inside the sandbox.
- Don't follow symlinks when copying or committing files that the sandbox could have changed. Refuse to write to `.pi/` through one.
- For model access, add a rule for only the model server's host and port, and only for that sandbox. Never widen the machine-wide `sbx` policy.
- Never store or read API keys. `sbx` asks for them in its own prompt and holds them. rho may start that prompt, but nothing may pass a key through rho. Don't run `/login` inside a sandbox. Have Git ignore `auth.json`.
- Block a provider that needs a key in every sandbox whose project doesn't list it, before Pi starts and before the user stores the key. If a block fails, stop.
- Never overwrite a user's file without asking, including existing files in `.pi/`.

## Working here

- Pi and `sbx` change often. Check their current docs and the installed version before relying on a flag.
- For a server on the host's `localhost`, Pi must use `host.docker.internal`, but the `sbx` network rule must name `localhost:<port>`.
- Deleting a sandbox also deletes its network rules. Restore them when recreating it.
- `sbx` adds a stored key only to HTTPS requests, unless its `secret.allowPlaintextHTTP` setting says otherwise. A custom secret for this machine needs the host `localhost`.
- Create sandboxes with `--skills=off`, so that `sbx`'s shared skills don't mix with rho's.
- Never attach an MCP server that `sbx` runs on the host. `rho mcp add` removes one again if `sbx` would run it there.
- `sbx mcp add` replaces a server of the same name without asking, and `sbx mcp rm` keeps its key. Use `rho mcp`, which handles both.
- Create sandboxes with `--static-mcp none`. Without it, code in a sandbox can attach any MCP server that is registered with `sbx`.
- Pi loads a repo's `.pi/` files only after project trust is granted. Docker's image grants it in `~/.pi/agent/settings.json` inside the sandbox, so don't replace that file or that folder.
- Always pass `--model` to Pi. The image sets a placeholder Anthropic key, which can make hosted models look available.
- Pi installs the packages in its `settings.json` when it starts, and replaces one whose pinned version changed. rho never runs `pi install`.
- Pin Pi packages to exact versions, and the Pi image to a digest. Never use `latest`.
- Pi extensions run on Linux inside the sandbox, so Mac-only extensions may not work.
- Deleting a sandbox deletes its sessions.
- The wizard runs rho on the Pi image's Node, which is 24.24 and older than `engines` requires. After changing the image or rho's use of Node, try `rho wizard` for real.

## Build and test

| Command | What it does |
| --- | --- |
| `npm ci` and `npm ci --prefix apps/desktop` | Install dependencies |
| `npm run check` | Run every check of the CLI and the app, then build. Do this before committing. |
| `npm run lint` | Check formatting and lint rules |
| `npm run format` | Fix formatting and safe lint errors |
| `npm run typecheck` | Check types |
| `npm test` | Run tests |
| `npm run build` | Compile to `dist/` |
| `node src/cli/main.ts` | Run the CLI without building |
| `npm --prefix apps/desktop run dev` | Show the app in a browser, with a fake rho. `?demo=<name>` shows one screen from `src/demo.ts`. |
| `npm --prefix apps/desktop run tauri dev` | Run the app with the CLI from this repo |
| `scripts/build-app.sh [--debug] [--dmg]` | Build the app with its own Node and rho |
| `node scripts/third-party-licenses.ts` | Print the licenses of what the app contains. `build-app.sh` runs it. |
| `scripts/update-openai-models.sh` | Update the list of OpenAI models from the Pi image. Run it after changing `PI_IMAGE`. |
| `scripts/release.sh` | Release a new version on GitHub. Only the user runs this. |
| `scripts/update-changelog.sh <version>` | Have Claude add a version to `CHANGELOG.md`. `release.sh` runs it, so don't edit that file in other changes. |

- Use npm, and the Node version in `.nvmrc`. Tests that start Git ran about ten times slower on Node 26.3.0.
- To support another resource type, add it to the table in `src/core/resources.ts`.
- `src/cli/wizard-program.ts` has the commands that Pi gets in the wizard. Add a new command there, or to its list of unavailable ones.
- A command that deletes or overwrites goes through `withApproval`, and calls `approve` with a plan before its first change. Put everything that its question says in the plan, and add the command to `previews.test.ts`.
- The app depends on the `--json` output, the plans and the error codes in [cli.md](docs/specs/cli.md#for-other-programs). Don't rename them.
- To find the models that a project may use, call `selectModels` or `readSelection` in `src/core/models.ts`. Only `src/core/model-keys.ts` knows placeholders and the `sbx secret` commands.
- Never store a key with `sbx secret set-custom --env`. That puts its placeholder in every new sandbox.
- The scripts in `src/core/settings.ts` and `src/core/sessions.ts` run inside the sandbox as text, so they can't use anything from outside their function.
- Pin every dependency to an exact version that is more than 14 days old. `.npmrc` enforces this, so don't override or weaken it without asking. See the [dependency rules](docs/setup/requirements.md#dependency-rules).
- Commit `package-lock.json`, and install with `npm ci`.
- `src/core` can't import from `src/cli` or use `console`. Biome enforces both.
- Only `src/cli/prompts.ts` imports Clack. Commands ask through its `Prompts` interface, which tests replace with `fake-prompts.ts`.
- To let the app run another rho command, add it to `src/rho/client.ts` and its test, and to the list in `src-tauri/src/allow.rs`. Both sides test against `src/rho/commands.json`.
- The app may import only types, `src/core/text.ts` and other code without Node from `src/core`.
- In the app, show anything from a sandbox as text, through `oneLine` or `showHidden`. Never let a screen start a sandbox unless the user asks.
- Use `.ts` extensions in relative imports, so that Node can run the source directly.
- Put tests next to the code, as `<name>.test.ts`.

## Scope of the first version

In scope: library, profiles, projects, OpenAI-compatible model providers, launch or resume, and the macOS app.

Out of scope: subscription logins such as a ChatGPT plan (planned for v0.2), risk scanning, importing arbitrary Git repos, a migration wizard, a skills creator, and other agent harnesses. Pi can write a resource in `rho wizard`, but rho has no special support for it.

## Deferred decisions

Ask before building anything that depends on one of these. Remove an item once it is designed.

- **Tighter network access:** the machine-wide `sbx` policy lets sandboxes reach more than the model server. The first version accepts this. How to restrict it is undecided.
- **ChatGPT plan login:** planned for v0.2. [ADR-012](docs/decisions/012-chatgpt-plan-logins.md) has the design. Don't build it until the login is shown to survive its token's expiry, in a check due around 10 January 2027.
- **Keeping sessions:** whether rho should copy sessions to the host, so that they outlast the sandbox.
- **Git in linked worktrees:** Git doesn't work there, because the main `.git` isn't mounted. If it is ever mounted, `git worktree prune` can disconnect other worktrees. See ADR-004.
- **Returning skill edits:** whether changes Pi makes to a copied skill should reach the project's fork.
- **GitHub access:** the sprint workflows call `gh`, which needs a token. A service key from [ADR-013](docs/decisions/013-profiles-choose-mcp-servers-and-keys.md) could supply one to `gh`, and to Git over HTTPS. Neither has been tried with GitHub.
- **Extensions with npm dependencies:** rho refuses them, because it can't install their packages.
- **Moving the model server:** an existing sandbox keeps its old network rule. How rho replaces it is undecided.
- **Shared repo folders:** how to handle packages such as `node_modules` in a repo used by both macOS and the Linux sandbox.
- **Publishing to npm:** rho is installed from GitHub as the package `rho-for-pi`, with the command `rho`. Before publishing, check that the name is free, and check for other tools with a `rho` command.
