# CLI commands

These commands are proposed. Every command that returns data supports `--json`, so that the desktop app can use it.

## Library

| Command | What it does |
| --- | --- |
| `rho library add <path> [--type skill\|extension]` | Copy a skill or extension into the library |
| `rho library list` | List library items |
| `rho library remove <name>` | Remove an item. Existing projects keep their copies. |

## Profiles

| Command | What it does |
| --- | --- |
| `rho profile create <name>` | Create a profile |
| `rho profile edit <name>` | Edit a profile. Only new projects are affected. |
| `rho profile list` | List profiles |

## Projects and sessions

| Command | What it does |
| --- | --- |
| `rho init --profile <name> [--mount <path>[:ro]]` | Create a project for the current folder |
| `rho` | Start a new session |
| `rho resume [session]` | Resume an earlier session |
| `rho sessions` | List the project's sessions |
| `rho projects` | List projects |

`rho init` asks before overwriting anything that already exists in the repo's `.pi/` folder.

## Machine

| Command | What it does |
| --- | --- |
| `rho model set <url>` | Set the model server's address |
| `rho model list` | List models |
| `rho doctor` | Check `sbx`, the Docker sign-in, the platform and the model server |
