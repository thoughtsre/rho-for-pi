# CLI commands

A tick means the command is built. The others are agreed, but not built.

| Command | Section | Built |
| --- | --- | :---: |
| `rho launch` | [Daily use](#daily-use) | ✅ |
| `rho resume` | [Daily use](#daily-use) | ✅ |
| `rho sessions` | [Daily use](#daily-use) | ✅ |
| `rho init` | [Projects](#projects) | ✅ |
| `rho project list` | [Projects](#projects) | ✅ |
| `rho project show` | [Projects](#projects) | ✅ |
| `rho project remove` | [Projects](#projects) | ✅ |
| `rho sandbox list` | [Sandbox](#sandbox) | ✅ |
| `rho sandbox reset` | [Sandbox](#sandbox) | ✅ |
| `rho sandbox remove` | [Sandbox](#sandbox) | ✅ |
| `rho sandbox prune` | [Sandbox](#sandbox) | ✅ |
| `rho resource add` | [Resources](#resources) | ✅ |
| `rho resource list` | [Resources](#resources) | ✅ |
| `rho resource remove` | [Resources](#resources) | ✅ |
| `rho profile create` | [Profiles](#profiles) | ✅ |
| `rho profile edit` | [Profiles](#profiles) | ✅ |
| `rho profile list` | [Profiles](#profiles) | ✅ |
| `rho profile show` | [Profiles](#profiles) | ✅ |
| `rho profile remove` | [Profiles](#profiles) | ✅ |
| `rho model set` | [Machine](#machine) | |
| `rho model list` | [Machine](#machine) | |
| `rho model use` | [Machine](#machine) | |
| `rho doctor` | [Machine](#machine) | |

`rho` on its own prints help.

Every command that returns data supports `--json`, so that the desktop app can use it. Commands that delete or overwrite something ask first, unless `--yes` is given. Without a terminal, they stop instead of asking.

## Daily use

| Command | What it does |
| --- | --- |
| `rho launch [project] [-- <pi options>]` | Run Pi in the current workspace's sandbox, creating it if needed. With a project ID, use that project instead. |
| `rho launch --interactive` | Choose the project from a list. `-i` is the short form. |
| `rho resume` | Choose one of the current workspace's latest 20 sessions, and continue it |
| `rho resume <session>` | Continue the session with this ID. The start of the ID is enough. |
| `rho sessions` | List the current workspace's latest 20 sessions, with their IDs |

A workspace is the repo, one of its worktrees, or a plain folder.

- `rho launch` needs a project. Without one it stops and suggests `rho init`, so a folder is never exposed to Pi by accident.
- In a repo, it uses the repo's project and mounts only the current worktree.
- Outside Git, it uses the nearest parent folder that is a project, and mounts that folder.
- With a project ID or `--interactive`, it works from any folder and mounts the project's own folder. In a repo, that is the main repo folder. To use a worktree, run `rho launch` inside it.
- A bare repo has no main folder, so its project can only be launched from a worktree.
- `--interactive` needs a terminal, and leaves out projects whose folder no longer exists.
- It replaces the sandbox's resources with the project's copies every time. Edits that Pi made to them in the sandbox are lost.
- It merges the project's packages and settings into Pi's own. Pi installs missing packages when it starts. If that fails, Pi warns and starts without the package.
- Only `rho launch` accepts options after `--`.

`rho resume` and `rho sessions` work on the sessions in the current workspace's sandbox:

- The list is newest first. It shows when each session last changed, and its name or first message.
- Without an ID, `rho resume` needs a terminal.
- An ID also works for a session that is too old for the list.
- Listing starts a stopped sandbox, but never creates one.
- `rho resume` prepares the sandbox as `rho launch` does, including replacing its resources.
- Sessions that Pi stores outside its default folder aren't listed. A `sessionDir` in the repo's `.pi/settings.json` can cause this.

## Projects

`show` and `remove` act on the current folder's project unless an ID is given.

| Command | What it does |
| --- | --- |
| `rho init [--profile <name>]` | Create a project for the current repo or plain folder, and its sandbox |
| `rho init [--profile <name>] [--update \| --reset]` | Apply a profile to an existing project |
| `rho project list` | List projects and their folders, marking folders that no longer exist |
| `rho project show [id]` | Show a project's resources, settings, worktrees and sandboxes |
| `rho project remove [id]` | Delete the project's sandboxes, copies and sessions |

- Without `--profile`, `rho init` asks which profile to use. Press Enter for none, and add resources to the project's folder by hand.
- Without a terminal, `rho init` creates a project with no profile unless one is given.
- Repo-level resources go into the current workspace's `.pi/`. rho asks before overwriting a file there, and never deletes one.
- `rho init` works without Git. It mentions that Git is recommended, but doesn't run `git init`.
- `rho init` refuses in the home folder, because that folder must never be mounted.
- If the sandbox can't be created, `rho init` keeps the project, and `rho launch` tries again.
- Worktrees use the repo's project, so they don't need their own `rho init`.

### Showing and removing a project

`rho project show` and `rho project remove` need `sbx`, but never start a sandbox. With an ID, they also work when the project's folder no longer exists.

- `show` lists the project's folder, its linked Git worktrees, and any other workspace that still has a sandbox. It marks folders that no longer exist.
- `show` leaves out a bare repo's own folder, because it has no files to work on.
- `remove` asks once. It lists the sandboxes that it will delete, and warns about those in use.
- `remove` deletes the sandboxes first, with their sessions, then rho's folder for the project. That folder holds the project's resources, settings and their history.
- If `remove` can't list the sandboxes, it deletes nothing. If it can't delete one of them, it keeps the project. Run it again to finish.
- `remove` never touches the user's repo or folder, including its `.pi/`.

### Applying a profile to an existing project

If the repo or folder is a project already, `rho init` applies a profile to it. It asks whether to update or reset, unless an option says so:

- **Update** adds the profile's resources, packages and settings, and replaces those that differ. It keeps everything else in the project.
- **Reset** leaves only what is in the profile. It lists what it will remove, and asks first.

Both keep the sandbox and its sessions. `--update` or `--reset` without `--profile` applies the project's last profile again. See [ADR-007](../decisions/007-reapply-a-profile-on-request.md).

## Sandbox

| Command | What it does |
| --- | --- |
| `rho sandbox list` | List every project's sandboxes and their workspaces, marking workspaces that no longer exist |
| `rho sandbox reset` | Delete the current workspace's sandbox and create it again, with its resources, settings and network rules |
| `rho sandbox remove` | Delete the current workspace's sandbox |
| `rho sandbox prune` | Delete every project's sandboxes whose workspace no longer exists |

These commands cover everyday use, so that users only need `sbx` itself to install it and sign in. Error messages name `rho` commands, not `sbx` ones.

Deleting a sandbox deletes its sessions and anything installed in it. `reset`, `remove` and `prune` say so before asking.

- `reset` and `remove` also warn if a terminal is attached to the sandbox. They can't tell if Pi kept running after its terminal closed.
- `reset` checks `models.json` and the extensions before it deletes anything.
- `prune` lists the workspaces first. A folder on a disconnected drive looks missing too, so check the list.
- rho only lists or prunes a sandbox that matches one of its projects.

## Resources

These commands manage the library. Existing projects keep their copies.

| Command | What it does |
| --- | --- |
| `rho resource add` | Ask what to add: the use-case, the type, then the path or package |
| `rho resource add <path>... [--use-case <name>] [--type <type>]` | Copy one resource, or a whole use-case folder, into the library |
| `rho resource add npm:<package>@<version> --use-case <name>` | Record a published Pi package. Nothing is downloaded on the host. |
| `rho resource list` | List the library |
| `rho resource remove <resource>` | Remove a resource, named as in the list |

- Without a path or package, `rho resource add` needs a terminal. It lists the use-cases, and can create one. For an extension, it takes a published package or a path. It adds one resource at a time.
- A use-case folder gets its own name as the use-case, unless `--use-case` gives another. See [what is imported](file-formats.md#importing-a-use-case-folder).
- `--type` is needed only when neither the resource's folder nor its shape shows its type.
- Adding something again refreshes it. rho asks before replacing resources that changed, and never removes ones that are gone from the source.
- `rho resource remove` refuses while a profile uses the resource, and names the profile.

## Profiles

| Command | What it does |
| --- | --- |
| `rho profile create <name>` | Pick the resources for a new profile from a list |
| `rho profile edit <name>` | Change what a profile picks |
| `rho profile list` | List profiles |
| `rho profile show <name>` | Show a profile, and where its file is |
| `rho profile remove <name>` | Remove a profile. Existing projects keep their copies. |

`create` and `edit` show a numbered list of the library, and need a terminal:

- Type numbers, ranges or use-case names to pick, such as `1-6 9 shared`.
- Put `-` in front to remove, such as `-3`.
- Press Enter to finish, or Ctrl+C to cancel.

`edit` starts from the current picks, and keeps the profile's settings and scopes. A package gets the version that the library has now. To change settings or scopes, edit the file that `show` names.

## Machine

| Command | What it does |
| --- | --- |
| `rho model set <url>` | Set the model server's address |
| `rho model list` | List the models the server offers |
| `rho model use <id> [--context-window <tokens>]` | Choose the default model |
| `rho doctor` | Check `sbx`, the Docker sign-in, the platform and the model server |

Model servers don't report the context window in a standard way, so `rho model use` asks for it if the option is missing.
