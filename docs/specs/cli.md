# CLI commands

`rho init`, `rho launch` and `rho project list` are built. The other commands are agreed, but not built. `rho` on its own prints help.

Every command that returns data supports `--json`, so that the desktop app can use it. Commands that delete something ask first, unless `--yes` is given.

## Daily use

| Command | What it does |
| --- | --- |
| `rho launch [project] [-- <pi options>]` | Run Pi in the current workspace's sandbox, creating it if needed. With a project ID, use that project instead. |
| `rho launch --interactive` | Choose the project from a list. `-i` is the short form. |
| `rho resume [session]` | Resume a session, or the latest one if none is given |
| `rho sessions` | List the current workspace's sessions |

A workspace is the repo, one of its worktrees, or a plain folder. `rho resume` picks from the current workspace's sessions. Until it is built, `rho launch -- --continue` resumes the latest one.

- `rho launch` needs a project. Without one it stops and suggests `rho init`, so a folder is never exposed to Pi by accident.
- In a repo, it uses the repo's project and mounts only the current worktree.
- Outside Git, it uses the nearest parent folder that is a project, and mounts that folder.
- With a project ID or `--interactive`, it works from any folder and mounts the project's own folder. In a repo, that is the main repo folder. To use a worktree, run `rho launch` inside it.
- A bare repo has no main folder, so its project can only be launched from a worktree.
- `--interactive` needs a terminal, and leaves out projects whose folder no longer exists.
- It replaces the sandbox's skills and extensions with the project's copies every time. Edits that Pi made to them in the sandbox are lost.
- Only `rho launch` accepts options after `--`.

## Projects

`show`, `edit` and `remove` act on the current folder's project unless an ID is given.

| Command | What it does |
| --- | --- |
| `rho init` | Create a project for the current repo or plain folder, and its sandbox |
| `rho project list` | List projects and their folders, marking folders that no longer exist |
| `rho project show [id]` | Show a project's settings, worktrees and sandboxes |
| `rho project edit [id]` | Edit `project.json` |
| `rho project remove [id]` | Delete the project's sandboxes, copies and sessions |

- `rho init --profile <name>` will fill the project from a profile. It isn't built. For now, add skills and extensions to the project's folder by hand.
- With a profile, `rho init` will ask before overwriting anything that already exists in the repo's `.pi/` folder.
- `rho init` works without Git. It mentions that Git is recommended, but doesn't run `git init`.
- `rho init` refuses in the home folder, because that folder must never be mounted.
- If the sandbox can't be created, `rho init` keeps the project, and `rho launch` tries again.
- `rho init` refuses if the repo or folder already has a project. Worktrees use the repo's project, so they don't need their own `rho init`.
- `rho project remove` never touches the user's repo, including its `.pi/` folder.

## Sandbox

| Command | What it does |
| --- | --- |
| `rho sandbox list` | List the project's sandboxes and their workspaces |
| `rho sandbox reset` | Delete the current workspace's sandbox and create it again, with its network rules |
| `rho sandbox remove` | Delete the current workspace's sandbox |
| `rho sandbox prune` | Delete sandboxes whose workspace no longer exists |

These commands cover everyday use, so that users only need `sbx` itself to install it and sign in. Error messages should name `rho` commands, not `sbx` ones, once these exist.

Deleting a sandbox deletes its sessions and anything installed in it. `reset`, `remove` and `prune` say so before asking.

## Library

| Command | What it does |
| --- | --- |
| `rho library add <path> [--type skill\|extension]` | Copy a skill or extension into the library |
| `rho library list` | List library items |
| `rho library remove <name>` | Remove an item. Existing projects keep their copies. |

`rho library remove` refuses if a profile still uses the item, and names the profile.

## Profiles

| Command | What it does |
| --- | --- |
| `rho profile create <name>` | Create a profile and open it for editing |
| `rho profile list` | List profiles |
| `rho profile show <name>` | Show a profile |
| `rho profile edit <name>` | Edit a profile. Only new projects are affected. |
| `rho profile remove <name>` | Remove a profile. Existing projects keep their copies. |

## Machine

| Command | What it does |
| --- | --- |
| `rho model set <url>` | Set the model server's address |
| `rho model list` | List the models the server offers |
| `rho model use <id> [--context-window <tokens>]` | Choose the default model |
| `rho doctor` | Check `sbx`, the Docker sign-in, the platform and the model server |

Model servers don't report the context window in a standard way, so `rho model use` asks for it if the option is missing.

## How editing works

`edit` commands open a copy of the JSON file in `$VISUAL` or `$EDITOR`. When the editor closes, rho validates the copy:

- **Valid:** rho replaces the original.
- **Invalid:** rho shows the errors and offers to reopen the copy. The original is unchanged until the copy is valid.
