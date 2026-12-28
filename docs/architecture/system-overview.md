# System overview

This describes the intended design. Only the code scaffold exists so far. The storage location and code layout are settled. The folder layout inside the storage location and the launch sequence are proposed. The [launch test](../setup/launch-test.md) showed that the mounts and environment variables work.

## Components

```txt
host                                      sandbox (one per workspace)
┌──────────────────────────────┐          ┌──────────────────────┐
│ rho CLI                      │  sbx     │ Pi                   │
│  └─ core                     ├─────────►│  reads agent/        │
│      ├─ library, profiles    │          │  writes sessions/    │
│      ├─ projects, Git        │  mounts  │  edits the workspace │
│      └─ sandbox interface    ├─────────►│                      │
└──────────────────────────────┘          └──────────┬───────────┘
                                                     │ one allowed
                                                     ▼ host:port
                                          OpenAI-compatible model server
```

rho is one npm package with two source folders:

- `src/core` holds all logic. It never prints to the terminal or reads command-line arguments.
- `src/cli` is a thin layer that reads commands, calls core and prints results.
- `src/cli` may import from `src/core`, but never the other way round. Biome enforces this.
- `apps/desktop` will hold the Tauri app, with its own `package.json`. It calls the bundled CLI and reads its `--json` output.
- Every `sbx` call goes through one sandbox interface in core, with a fake version for tests. `sbx` changes quickly, and Linux may need different handling.

## Storage on the host

```txt
~/.config/rho/
├── config.json               # this machine's settings, such as the model server
├── library/                  # one Git repo
│   ├── skills/<name>/SKILL.md
│   ├── extensions/<name>/
│   └── profiles/<name>.json
└── projects/<id>/            # one Git repo per project
    ├── project.json          # not mounted
    ├── agent/                # mounted: Pi's agent folder for this project
    │   ├── settings.json
    │   ├── models.json       # written by rho at launch, ignored by Git
    │   ├── auth.json         # created by Pi, ignored by Git
    │   ├── models-store.json # created by Pi, ignored by Git
    │   ├── skills/
    │   └── extensions/
    └── sessions/             # mounted, ignored by Git
```

The JSON files are defined in [file formats](../specs/file-formats.md).

## Launch sequence

1. Find the workspace and project for the current folder, using Git if it is a repo.
2. Check that `sbx` is installed, signed in and a supported version, and that the model server answers.
3. Write the project's `models.json` from `config.json`, and make sure its `settings.json` grants project trust.
4. Reuse the workspace's sandbox if it exists. Otherwise create it with the saved mounts, then add its network rules, including the model server's address.
5. In a Git repo, create placeholders in the sandbox for the other worktrees.
6. Start Pi attached to the current terminal, new or resumed.
7. When Pi exits, commit any changes in the project's user-level copies. Changes Pi makes to a skill stay in that project's fork.

rho points Pi at the mounted folders with `PI_CODING_AGENT_DIR` and `PI_CODING_AGENT_SESSION_DIR`.

## Mounts

| Folder | When |
| --- | --- |
| The workspace | Always |
| The project's `agent/` and `sessions/` | Always |
| The main repo's `.git` | Only for a linked worktree, because Git doesn't work without it |
| Extra folders from `project.json` | When listed |

## Reaching the model server

| Server address | `baseUrl` that Pi uses | Network rule |
| --- | --- | --- |
| `localhost` on this machine | `host.docker.internal`, same port | `localhost:<port>` |
| Any other host, such as a Tailscale hostname | The configured URL, unchanged | `<host>:<port>` |

The first row follows Docker's documentation and hasn't been tested. The `sbx` proxy translates `host.docker.internal` to `localhost`, so the rule must name `localhost`.

The second row was tested with an HTTPS address served through Tailscale from another machine.

## Trust boundary

The sandbox protects only what isn't shared with it. The rules that follow from this are in [AGENTS.md](../../AGENTS.md#safety-rules). The reasons are:

- **Mounted folders are writable by Pi.** Treat their contents as untrusted when rho reads, copies or commits them.
- **rho's `.git` sits one level above the mounted folders.** If Pi could write to it, Pi could plant a hook that runs on the host.
- **The workspace repo is mounted writable, including its `.git`.** Pi can change that repo's hooks, and they run when the user next uses Git there. This risk remains. A linked worktree has the same risk, because the main `.git` is mounted. `sbx run --clone` works on a private copy and is a possible later option.
- **The machine-wide `sbx` policy also applies.** It can allow many destinations beyond the model server, and rho's rules only add to it. The first version accepts this.
- **Extensions run inside the Pi process with its full permissions.** They can use anything the sandbox can reach, including the model server.
