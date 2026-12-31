# System overview

This describes how rho is built: a CLI, and a desktop app that calls it.

## Components

```txt
host                                      sandbox (one per workspace)
┌──────────────────────────────┐          ┌──────────────────────┐
│ rho CLI                      │  copies  │ Pi                   │
│  └─ core                     ├─────────►│  its own settings    │
│      ├─ launch               │          │  its own sessions    │
│      └─ sandbox interface    │  mounts  │                      │
│ the workspace folder         ├─────────►│  the workspace       │
└──────────────────────────────┘          └──────────┬───────────┘
                                                     │ one allowed
                                                     ▼ host:port
                                          OpenAI-compatible model server
```

rho is one npm package with two source folders:

- `src/core` holds all logic. It never prints to the terminal or reads command-line arguments.
- `src/cli` is a thin layer that reads commands, calls core and prints results.
- `src/cli` may import from `src/core`, but never the other way round. Biome enforces this.
- Every `sbx` call goes through one sandbox interface in core, with a fake version for tests. `sbx` changes quickly, and Linux may need different handling.

### Desktop app

`apps/desktop` is a Tauri app with its own `package.json`. It holds no logic about projects, sandboxes or models. See [ADR-009](../decisions/009-app-calls-the-bundled-cli.md).

```txt
React ──► Rust ──► the app's own Node and rho ──► core
            └────► iTerm or Terminal ──► rho launch, resume, wizard, key or mcp
```

- `src/rho` has one function for each rho command that the app uses, and a fake for tests.
- `src/screens` is the main window, and `src/panel` is the menu bar panel. They use the components in `src/design`.
- The panel asks the main window to launch Pi. The main window stays open in the background, so launches go on when it is closed.
- `src-tauri` runs rho, opens the terminal, shows files in Finder, and owns the windows and the menu bar icon.
- The app never receives an API key or login. It opens the rho command in the terminal, where `sbx` asks. Then it reads `rho key list` or `rho mcp list` until the change shows.
- An app opened from Finder doesn't get the shell's `PATH`. Rust asks the login shell for it once, to find `sbx` and `git`.

## Storage on the host

```txt
~/.config/rho/
├── models.json               # the model providers, in Pi's own format
├── keys.json                 # names and hosts of keys for other services
├── models.json.bak           # the one before the wizard last changed it
├── library/                  # one Git repo
│   ├── use-cases/<name>/
│   │   ├── use-case.json     # packages, and which resources are repo-level
│   │   ├── skills/  extensions/  prompts/
│   │   └── agents/  workflows/  bin/  mcp/
│   └── profiles/<name>.json
└── projects/<id>/            # one Git repo per project
    ├── project.json
    ├── skills/  extensions/  prompts/
    └── agents/  workflows/  bin/  mcp/
```

A project's six resource folders are copied into the sandbox at launch. They have the same names in Pi's own folder, `~/.pi/agent`.

rho commits to these Git repos itself, before and after each change it makes. Edits made by hand get their own commit. Hooks, signing and the user's Git settings are off, and `auth.json` is ignored.

While `rho wizard` is open, `~/.cache/rho/wizard/` holds the draft that Pi works on. `wizard-before/` next to it has the settings that the draft was made from. `wizard.pid` stops a second wizard. A draft that waits for its review stays there after the wizard ends.

The JSON files are defined in [file formats](../specs/file-formats.md).

### Looking up a package's version

When the user adds a package without a version, rho asks npm for the current one. The request comes from the host. It sends only the package's name, and rho downloads nothing else. rho treats the answer as untrusted, and accepts only an exact version.

## Launch sequence

1. Find the project, and stop if there is none. In Git, it is the repo's project. Outside Git, it is the nearest parent folder that is a project. The user can also name or choose one.
2. Choose the workspace to mount: the top of the current Git repo or worktree. Outside Git, or for a project that the user named or chose, it is the project's folder.
3. Refuse a workspace that would expose the user's keys, Pi setup or rho's storage.
4. Read `models.json`, and choose the models that the project may use. Stop if there is none. Stop too if an extension needs npm packages, or if `keys.json` lacks a key that the project lists. Stop if a remote MCP server that it lists isn't registered with `sbx`, or runs on the host.
5. Reuse the workspace's sandbox, after checking that nothing else is mounted. Refuse one that could attach any MCP server itself, if `sbx` has any. Create it if it doesn't exist. A new sandbox starts without MCP servers.
6. Replace `models.json`, with only the project's models in it, and the project's resource folders in the sandbox, and make Pi's user their owner. Scripts are copied one by one, because Pi keeps its own tools in `bin/`.
7. Merge the project's packages and settings into Pi's `settings.json`, and its local MCP servers into Pi's `mcp.json`.
8. Allow the hosts of the project's service keys. Then block every provider that needs an API key and isn't the project's, and allow the addresses of the project's models. Last, attach the project's remote MCP servers, detach all others, and check the result.
9. Run Pi attached to the current terminal, using the project's first model, or a resumed session's own model. Pass the project's variables and the placeholders of its keys, for this session only. Pi first installs any package that is missing or has another version.

Steps 6 to 8 are safe to repeat, so they happen at every launch. `rho init` creates the project, then does step 5.

Only the workspace is mounted. See [ADR-005](../decisions/005-mount-only-the-workspace.md).

### Merging settings

Step 7 runs a small Node script inside the sandbox, because the host doesn't read the sandbox's settings. The script keeps the image's own settings, including project trust.

It records what it set in `rho-state.json`, next to `settings.json`. At the next launch it takes back whatever the project no longer has: settings, packages and scripts. It leaves a setting that was changed inside the sandbox, unless the project still sets it. It always takes back a local MCP server.

### Listing sessions

`rho sessions` and `rho resume` run another Node script inside the sandbox. It prints each session's ID, name, first message and time. The host checks this output, because Pi can change it. It accepts only valid IDs, shortens the text, and strips characters that could control the terminal.

`rho resume` runs a similar script to find the model that the session used last. rho must name a model when it starts Pi, and Pi uses that one instead of the session's. The host uses the result only if the project may use that model.

## Reaching the model server

| Server | `baseUrl` in `models.json` | Network rule that rho adds |
| --- | --- | --- |
| On this machine | `http://host.docker.internal:<port>/v1` | `localhost:<port>` |
| On any other host, such as a Tailscale hostname | Its normal URL | `<host>:<port>` |

The first row follows Docker's documentation and hasn't been tested. The `sbx` proxy translates `host.docker.internal` to `localhost`, so the rule must name `localhost`.

The second row was tested with an HTTPS address served through Tailscale from another machine.

### Providers that need an API key

`sbx` stores the key on the host. Its proxy adds the key to requests as they leave a sandbox. See [ADR-011](../decisions/011-profiles-choose-models.md).

- A stored key works in all sandboxes at once, and the machine-wide policy already allows OpenAI. So rho blocks such a provider wherever the project doesn't list it.
- `rho model add` and `rho key set` block the provider in existing sandboxes before `sbx` asks for the key. Each launch does it again.
- `sbx` asks for the key in its own prompt, which rho starts in the terminal. rho reads only which keys exist.
- rho checks with `sbx` that a block works, and doesn't start Pi if it doesn't.
- `sbx` refuses a rule that contradicts an earlier one, so rho removes the old rule first.

## Trust boundary

The sandbox protects only what isn't shared with it. The rules that follow from this are in [AGENTS.md](../../AGENTS.md#safety-rules). The reasons are:

- **The workspace is writable by Pi.** Treat its contents as untrusted when rho reads or copies them.
- **The workspace's `.pi/` is writable by Pi too.** `rho init` refuses to write there through a symlink, which could lead anywhere on the host.
- **Copies go one way, except from the wizard.** Pi can change its copies in the sandbox, but not the originals on the host.
- **The wizard's draft comes back from a sandbox.** rho deletes the sandbox first, checks a private copy, and saves only what the user approved. See [ADR-008](../decisions/008-wizard-works-on-a-draft.md).
- **The app's interface can't run programs or read files.** Rust runs only the rho commands on its list, and passes each argument separately. Deleting commands need a preview or its approval. The window loads no remote content.
- **Session lists and a session's model come from the sandbox.** They are the only session data that rho reads. rho shows them as text, and never saves them on the host.
- **`rho doctor` reads only a status code from the sandbox.** It asks for the model server's list of models there, and discards the list. If the request can't run, it shows the error as text.
- **The workspace repo is mounted writable, including its `.git`.** Pi can change that repo's hooks, and they run when the user next uses Git there. This risk remains. `sbx run --clone` works on a private copy and is a possible later option.
- **The machine-wide `sbx` policy also applies.** It can allow many destinations beyond the model server, and rho's rules only add to it. The first version accepts this.
- **An API key never enters the sandbox, but code there can use it.** In a project that lists a model with a key, anything in the sandbox can call that server and spend money. The block covers a whole server, not single models.
- **A service key works wherever its placeholder is known.** Unlike a model server, rho doesn't block the service in other projects. The placeholder is random, and only a project that lists the key gets it. See [ADR-013](../decisions/013-profiles-choose-mcp-servers-and-keys.md).
- **A local MCP server is code in the sandbox.** Pi starts it there, never on the host. It sees Pi's variables, so a key there is only a placeholder.
- **Code in a new sandbox can't attach MCP servers.** By default, it could attach any server registered with `sbx`, and use its login. Network rules don't limit this traffic. Sandboxes from rho 0.1.2 or earlier stay open until they are reset. A launch refuses one while `sbx` has any server. See [MCP servers and service keys](mcp-and-service-keys.md).
- **An attached remote server works for all code in the sandbox.** The login or key stays in `sbx`, but a server that repeats its key would show it to the sandbox.
- **Extensions run inside the Pi process with its full permissions.** They can use anything the sandbox can reach, including the model server.
