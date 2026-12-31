# CLI commands

A tick means the command is built.

| Command | Section | Built |
| --- | --- | :---: |
| `rho launch` | [Daily use](#daily-use) | ✅ |
| `rho resume` | [Daily use](#daily-use) | ✅ |
| `rho sessions` | [Daily use](#daily-use) | ✅ |
| `rho init` | [Projects](#projects) | ✅ |
| `rho project list` | [Projects](#projects) | ✅ |
| `rho project show` | [Projects](#projects) | ✅ |
| `rho project move` | [Projects](#projects) | ✅ |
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
| `rho model add` | [Models](#models) | ✅ |
| `rho model probe` | [Models](#models) | ✅ |
| `rho model list` | [Models](#models) | ✅ |
| `rho model remove` | [Models](#models) | ✅ |
| `rho key add` | [API keys](#api-keys) | ✅ |
| `rho key list` | [API keys](#api-keys) | ✅ |
| `rho key set` | [API keys](#api-keys) | ✅ |
| `rho key remove` | [API keys](#api-keys) | ✅ |
| `rho mcp add` | [Remote MCP servers](#remote-mcp-servers) | ✅ |
| `rho mcp list` | [Remote MCP servers](#remote-mcp-servers) | ✅ |
| `rho mcp login` | [Remote MCP servers](#remote-mcp-servers) | ✅ |
| `rho mcp remove` | [Remote MCP servers](#remote-mcp-servers) | ✅ |
| `rho wizard` | [Wizard](#wizard) | ✅ |
| `rho doctor` | [Machine](#machine) | ✅ |

Every command that returns data supports `--json`, so that the desktop app can use it. Commands that delete or overwrite something ask first, unless `--yes` is given. Without a terminal, they stop instead of asking.

## For other programs

The desktop app uses these options. See [ADR-009](../decisions/009-app-calls-the-bundled-cli.md). The types of what `--json` prints are in `src/core/output.ts`.

### Previews

`rho init`, `project remove`, `sandbox reset|remove|prune`, `resource add|remove`, `profile remove` and `model remove` have these options:

| Option | What it does |
| --- | --- |
| `--preview` | Print what the command would do as JSON, with an `id`, and change nothing |
| `--approve <id>` | Do it, but only if a new preview would have the same `id` |

- `kind` says which sort of plan it is. The plans are defined in `src/core/plan.ts`.
- If something changed since the preview, `--approve` does nothing and stops with the code `changed`.
- `--keep-existing` leaves files that differ. `rho init` applies it to `.pi/`, and `rho resource add` to the library.

### Errors

With `--json`, `--preview`, `--approve` or `--json-input`, an error also goes to stdout as `{"error": {"code": "...", "message": "..."}}`. The exit code is 1. `rho doctor` prints only its checks.

| Code | Meaning |
| --- | --- |
| `changed` | The preview or review is out of date |
| `no-project`, `project-exists` | The folder isn't a project, or is one already |
| `folder-missing`, `unsafe-folder` | The folder is gone, or must not be mounted |
| `no-sandbox`, `sandbox-stopped`, `wrong-mounts` | The sandbox doesn't exist, isn't running, or can see other folders |
| `sandbox-not-ready` | The main change is done, but its new sandbox isn't ready |
| `sbx-missing` | `sbx` isn't installed |
| `no-model` | `models.json` doesn't exist |
| `no-allowed-model` | `models.json` has no model that this project may use |
| `unknown-key` | The project lists a key that `keys.json` doesn't have |
| `unknown-server`, `host-server` | A listed MCP server isn't in `sbx`, or runs on this Mac |
| `open-sandbox` | The sandbox could attach any MCP server itself. `rho sandbox reset` fixes that. |
| `unreachable` | The model server or npm gives no answer |
| `needs-key` | The model server wants an API key |
| `name-taken` | Another provider or MCP server has this name |
| `in-use` | A profile still uses the resource |
| `npm-dependencies` | The extension needs npm packages |
| `wizard-open`, `no-draft`, `bad-draft`, `conflict` | The wizard is open, or its draft doesn't exist, can't be used, or conflicts with the user's edits |
| `other` | Anything else. Show the message. |

## Menu and questions

In a terminal, `rho` on its own shows a menu of its commands. A group, such as `profile`, opens a second list. rho runs the chosen command, then exits. Without a terminal, `rho` prints help.

- rho asks questions only if both the input and stderr are a terminal. Questions and progress go to stderr, so that they don't mix with results.
- Choose from a list with the arrow keys and Enter. In a list with checkboxes, Space picks or clears an item.
- Yes/no questions about deleting or overwriting start on No.
- If an answer has a problem, rho says why, and the user can correct it.
- Ctrl+C, Ctrl+D or Esc cancels a question.
- If the name of a profile or resource is missing, rho shows a list. Without a terminal, it stops and says what to give.
- Commands that wait for a model server or a sandbox show a spinner, but not with `--json`.

## Daily use

| Command | What it does |
| --- | --- |
| `rho launch [project] [-- <pi options>]` | Run Pi in the current workspace's sandbox, creating it if needed. With a project ID, use that project instead. |
| `rho launch --interactive` | Choose the project from a list. `-i` is the short form. |
| `rho resume` | Choose one of the current workspace's latest 20 sessions, and continue it |
| `rho resume <session>` | Continue the session with this ID. The start of the ID is enough. |
| `rho sessions` | List the current workspace's latest 20 sessions, with their IDs |
| `rho launch [project] --prepare` | Do everything except run Pi |
| `rho launch [project] --prepared [-- <pi options>]` | Check the sandbox's mounts again, then run Pi |

A workspace is the repo, one of its worktrees, or a plain folder.

- `rho launch` needs a project, so a folder is never exposed to Pi by accident. Outside one, it says so and lists the other projects. It stops and suggests `rho init` if there are none, or no terminal.
- In a repo, it uses the repo's project and mounts only the current worktree.
- Outside Git, it uses the nearest parent folder that is a project, and mounts that folder.
- With a project ID or `--interactive`, it works from any folder and mounts the project's own folder. In a repo, that is the main repo folder. To use a worktree, run `rho launch` inside it.
- A bare repo has no main folder, so its project can only be launched from a worktree.
- `--interactive` needs a terminal, and leaves out projects whose folder no longer exists.
- It replaces the sandbox's resources with the project's copies every time. Edits that Pi made to them in the sandbox are lost.
- It merges the project's packages and settings into Pi's own. Pi installs missing packages when it starts. If that fails, Pi warns and starts without the package.
- Only `rho launch` accepts options after `--`.
- `--prepare --json` prints a line of JSON when each step starts and ends. The steps are `folder`, `sandbox`, `copy` and `network`. A `plan` line says what will be copied, and which addresses are allowed (`hosts`) or stay blocked (`blocked`). It names the project's `keys`, `env` variables and `mcpServers`, if there are any.
- `--prepared` doesn't copy anything, so use it right after `--prepare`. It blocks providers that need a key again.
- Pi gets the project's [keys and variables](file-formats.md#keys-and-variables-in-a-profile) for that session only. A launch stops if rho doesn't have a key that the project lists.
- A launch attaches the project's [remote MCP servers](#remote-mcp-servers) to the sandbox, and detaches all others.
- A launch copies only the [models that the project may use](file-formats.md#models-in-a-profile). It blocks every other provider that needs an API key. If it can't, Pi doesn't start.

`rho resume` and `rho sessions` work on the sessions in the current workspace's sandbox:

- The list is newest first. It shows when each session last changed, and its name or first message.
- Without an ID, `rho resume` needs a terminal.
- An ID also works for a session that is too old for the list.
- Listing starts a stopped sandbox, but never creates one. With `--no-start`, it stops instead.
- `rho resume` prepares the sandbox as `rho launch` does, including replacing its resources.
- `rho resume` keeps the model that the session used last. If the project can't use it any more, rho says so and uses the project's first model.
- Sessions that Pi stores outside its default folder aren't listed. A `sessionDir` in the repo's `.pi/settings.json` can cause this.

## Projects

`show` and `remove` act on the current folder's project unless an ID is given.

| Command | What it does |
| --- | --- |
| `rho init [--profile <name>]` | Create a project for the current repo or plain folder, and its sandbox |
| `rho init [--profile <name>] [--update \| --reset]` | Apply a profile to an existing project |
| `rho project list` | List projects and their folders, marking folders that no longer exist |
| `rho project show [id]` | Show a project's resources, settings, worktrees and sandboxes |
| `rho project move <id> <folder>` | Say where a project's folder is now, after the user moved it |
| `rho project remove [id]` | Delete the project's sandboxes, copies and sessions |

- Without `--profile`, `rho init` asks which profile to use. Choose "none" to add resources to the project's folder by hand.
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

### Moving a project's folder

If the user moves or renames a project's folder, `rho project move` points the project at its new place.

- It refuses while the old folder still exists.
- It checks the new folder as `rho init` does, and refuses one that has a project.
- The next launch creates a new sandbox. The old one keeps its sessions until `rho sandbox prune` deletes it.

### Applying a profile to an existing project

If the repo or folder is a project already, `rho init` applies a profile to it. It asks whether to update or reset, unless an option says so:

- **Update** adds the profile's resources, packages, settings, keys, variables and MCP servers, and replaces those that differ. It keeps everything else in the project.
- **Reset** leaves only what is in the profile. It lists what it will remove, and asks first.

The list of models is replaced as a whole. An update keeps the project's list if the profile has none, and a reset removes it. Plans call the list `models`. They call a key `keys/NAME`, a variable `env/NAME` and a remote server `mcpServers/NAME`.

Both keep the sandbox and its sessions. `--update` or `--reset` without `--profile` applies the project's last profile again. See [ADR-007](../decisions/007-reapply-a-profile-on-request.md).

## Sandbox

| Command | What it does |
| --- | --- |
| `rho sandbox list` | List every project's sandboxes and their workspaces, marking workspaces that no longer exist |
| `rho sandbox reset [name]` | Delete the current workspace's sandbox and create it again, with its resources, settings and network rules |
| `rho sandbox remove [name]` | Delete the current workspace's sandbox |
| `rho sandbox prune` | Delete every project's sandboxes whose workspace no longer exists |

These commands cover everyday use, so that users only need `sbx` itself to install it and sign in. Error messages name `rho` commands, not `sbx` ones.

Deleting a sandbox deletes its sessions and anything installed in it. `reset`, `remove` and `prune` say so before asking.

- With a name from the list, `reset` and `remove` act on that sandbox from any folder.
- `reset` and `remove` also warn if a terminal is attached to the sandbox. They can't tell if Pi kept running after its terminal closed.
- `reset` checks `models.json` and the extensions before it deletes anything.
- `prune` lists the workspaces first. A folder on a disconnected drive looks missing too, so check the list.
- rho only lists or prunes a sandbox that matches one of its projects.
- `list --json` also says when each sandbox was last used, and whether a terminal is attached.

## Resources

These commands manage the library. Existing projects keep their copies.

| Command | What it does |
| --- | --- |
| `rho resource add` | Ask what to add: the use-case, the type, then the path or package |
| `rho resource add <path>... [--use-case <name>] [--type <type>]` | Copy one resource, or a whole use-case folder, into the library |
| `rho resource add <package> --use-case <name>` | Record a [published Pi package](#adding-a-package). The host doesn't download it. |
| `rho resource add npm:<package>@<version> --type mcp --name <name> --use-case <name>` | Add a [local MCP server](#adding-a-local-mcp-server) from a package |
| `rho resource list` | List the library |
| `rho resource remove [resource]` | Remove a resource, named as in the list |

- Without a path or package, `rho resource add` needs a terminal. It lists the use-cases, and can create one. For an extension, it takes a published package or a path. It adds one resource at a time.
- A use-case folder gets its own name as the use-case, unless `--use-case` gives another. See [what is imported](file-formats.md#importing-a-use-case-folder).
- `--type` is needed only when neither the resource's folder nor its shape shows its type. An extension can be a file, a folder or a package.
- Adding something again refreshes it. rho asks before replacing resources that changed, and never removes ones that are gone from the source.
- `rho resource remove` refuses while a profile uses the resource, and names the profile.

### Adding a package

| What the user types | With this `--type` | What rho takes it for |
| --- | --- | --- |
| `npm:<name>`, with or without `@<version>` | `extension`, `package` or none | A package |
| `@scope/name`, `@scope/name@<version>` or `name@<version>` | `extension` or none | A package, unless a file or folder has that path |
| `name` | `extension` or none | A path |
| Any of these | `package` | A package |

- Without a version, rho asks npm for the current one, and asks the user before adding it. `--yes` agrees.
- rho sends npm only the package's name.
- The library always has an exact version. rho refuses tags and ranges, such as `@latest` or `@^1`.
- In a preview, `packages` lists the packages that would be added or replaced, with their versions. If npm's current version changes before `--approve`, the command stops with the code `changed`.

### Adding a local MCP server

```bash
rho resource add npm:firecrawl-mcp@1.2.3 --type mcp --name firecrawl \
  --keys FIRECRAWL_API_KEY --use-case research
```

- rho writes the server's [file](file-formats.md#local-mcp-server-mcpnamejson), which runs the package with `npx`. The host doesn't download it.
- The version must be exact. rho doesn't ask npm for the current one.
- `--keys` names the variables that the server reads. The file only refers to them. The project's profile has to list them too.
- For a server that needs anything else, write the file and add it by its path.
- In `rho resource list --json`, `needs` has the variables that a local MCP server reads.

## Profiles

| Command | What it does |
| --- | --- |
| `rho profile create [name] [<options>]` | Make a profile, and pick its resources and models from a list or with options |
| `rho profile edit [name] [<options>]` | Change a profile, from a list or with options |
| `rho profile list` | List profiles |
| `rho profile show [name]` | Show a profile, and where its file is |
| `rho profile remove [name]` | Remove a profile. Existing projects keep their copies. |

### Picking from a list

Without options, `create` and `edit` show the library as checkboxes in a terminal:

- Press Space on a resource to pick or clear it, or on a use-case for all of its resources.
- Press Enter to save, or Esc to cancel.
- If two picks have the same name, rho says so and asks again, with the picks kept.
- Pick nothing for plain Pi. If the library is empty, rho skips this list.

Without a terminal, `create <name>` saves an empty profile, and `edit` needs an option.

rho then asks which models the profile's projects may use, and which one Pi starts with. It asks only if a model in `models.json` needs an API key, or the profile has a list already. Pick none for every model that needs no key. If you have [keys for other services](#keys-for-other-services), it asks about those too, and about [remote MCP servers](#remote-mcp-servers).

`edit` starts from the current picks, and keeps the profile's settings and scopes. A package gets the version that the library has now. A resource that left the library is dropped.

### If every model needs an API key

A project then has a model only if its profile lists one. rho says why, and which command to use, in these places:

- After `rho profile create` or `edit`, if the profile lists no models.
- After `rho init`, if the new project has no model. It still creates the project.
- When a launch stops with `no-allowed-model`.

`rho model add` says the same after adding a model that needs a key, even if other models need none.

### Changing a profile with options

With any of these options, rho doesn't show the checkboxes, so no terminal is needed:

| Option | What it does |
| --- | --- |
| `--add <name...>` | Pick resources. A package that is picked already gets the library's version. |
| `--remove <name...>` | Leave out resources |
| `--repo-level <name...>` | Make picked resources repo-level |
| `--user-level <name...>` | Make picked resources user-level |
| `--set <setting=value...>` | Set Pi settings |
| `--unset <setting...>` | Remove Pi settings from the profile. Only `edit` has this. |
| `--models <provider/id...>` | Replace the whole list of models. Pi starts with the first one. |
| `--keys <name...>` | Replace the whole list of keys for other services |
| `--no-keys` | Remove the list. Only `edit` has this. |
| `--env <name=value...>` | Set variables |
| `--unset-env <name...>` | Remove variables. Only `edit` has this. |
| `--mcp-servers <name...>` | Replace the whole list of remote MCP servers |
| `--no-mcp-servers` | Remove the list. Only `edit` has this. |
| `--default-models` | Remove the list, which allows every model that needs no API key. Only `edit` has this. |

```bash
rho profile create research --add coding shared/skills/think --remove coding/skills/commit
rho profile edit research --add coding/prompts/sprint.md --repo-level coding/skills/plan
rho profile edit research --set defaultThinkingLevel=high --unset hideThinkingBlock
rho profile edit research --models openai-api/MODEL_ID local/MODEL_ID
rho profile edit research --keys FIRECRAWL_API_KEY --env LOG_LEVEL=debug
```

Names:

- A name is a resource, as `rho resource list` prints it, or a use-case for everything in it.
- A resource's own name wins over its use-case. So `--add coding --remove coding/skills/commit` picks all but one.
- `--remove` also takes a resource that left the library. For a package that isn't in the library, use the name that `rho profile show` prints.
- Put the profile's name before the options. Each option takes every name that follows it, and can be repeated.

Changes:

- Only what is named changes. Unlike the checkboxes, options don't update other packages or drop resources that left the library.
- `create` needs only a name. A profile can have no resources, no models, or neither.
- `--models` refuses a model that isn't in `models.json`. rho says when a new one sends prompts and code to a provider that needs an API key.
- `--keys` refuses a key that rho doesn't have, and `--mcp-servers` a server that a launch would refuse. rho says what a new one gives access to.
- rho saves nothing if any name matches nothing, or if two options contradict each other.
- A scope can only be given to a picked resource, and not to a package.

Settings:

- `--set` reads the value as JSON if it can, and otherwise as text. `true` is a boolean, and `high` is text.
- A value that starts with `{`, `[` or `"` must be valid JSON. To set a number as text, quote it twice: `'name="5"'`.
- Only top-level settings can be set, because a profile replaces each one as a whole. For a setting inside another, give all of it: `--set 'compaction={"enabled":false}'`.

## Models

These commands manage `models.json`, which every project shares. Changes apply at the next launch. To switch models during a session, use `/model` in Pi.

| Command | What it does |
| --- | --- |
| `rho model add` | Connect to a model provider, and choose which of its models to add |
| `rho model add <id>... [<options>]` | Add models by ID, without questions |
| `rho model probe <url>` | Show which models a server offers, and change nothing |
| `rho model list` | List the models in `models.json`, and compare them with what each server offers |
| `rho model remove [id]` | Remove a model from `models.json` |
| `rho model remove --provider <name>` | Remove a provider, with all its models |

### Adding models

Without an ID or options, `rho model add` needs a terminal. It asks for:

1. Which provider has the model: one in the file, a new one, or OpenAI's API. For OpenAI, the only other question is the [API key](#openais-api).
2. For a new provider, its server's URL and a name. rho suggests a name from the URL's host.
3. The models to add, picked with checkboxes.
4. Which of the chosen models support thinking.
5. The context window of each chosen model, if the server doesn't report it.
6. Which model Pi starts with, if there is more than one. rho puts it first in the file.

It then shows the settings for each model. Choose "Save", or choose a model to change its settings first. rho suggests:

| Setting | Suggestion |
| --- | --- |
| Context window | `max_model_len` from the server. rho asks if the server doesn't report it. |
| Image input | On if the server reports `model_type` as `vlm`, otherwise off |
| Maximum output tokens | 32,000, or a quarter of the context window if that is smaller |

- For a server on this machine, type its `localhost` address. rho saves it as `host.docker.internal`, which is how the sandbox reaches it.
- If there is nothing at the URL, rho tries it with `/v1` at the end, and saves the one that worked.
- rho refuses a URL with a username, password or query, because it doesn't store credentials. It doesn't follow redirects.
- rho connects to the server for its list of models. If a provider's server can't be reached, rho says so and asks again.
- If the URL of a new provider is in the file already, rho adds to that provider and doesn't ask for a name.
- Run it again to change the model that Pi starts with. If the file has several models, press Enter without picking any to add none.
- rho never changes the settings of a model that is in the file already. To change them, edit the file, or remove the model and add it again.
- A model with thinking gets `"reasoning": true` and a `thinkingLevelMap` with every level from `off` to `xhigh`. Without the map, Pi doesn't offer `xhigh`.
- rho can't detect which levels a server accepts. If it rejects one, edit the map in `models.json`. For example, some servers may expect `none` instead of `off`.
- Sampling and `compat` options aren't detected. Add them by hand if the server needs them.
- If the server refuses, rho asks whether it needs an API key. See [providers that need an API key](#providers-that-need-an-api-key).
- Nothing is saved until the end, so cancelling any question changes nothing.

### Adding models with options

With an ID or any option, rho asks nothing, so no terminal is needed:

```bash
rho model add MODEL_ID --provider local --thinking
rho model add MODEL_ID --url https://host/v1 --name office --context-window 131072
rho model add MODEL_ID --provider local --start
```

| Option | What it does |
| --- | --- |
| `--provider <name>` | Use this provider in the file |
| `--url <url>` | Use this server. rho adds a provider unless the file has one with this URL. |
| `--name <name>` | Name the new provider. Without it, rho uses the name that it would suggest. |
| `--key` | The new provider needs an API key |
| `--context-window <tokens>`, `--max-tokens <tokens>` | Set the sizes |
| `--images`, `--no-images` | Set whether the models accept images |
| `--thinking` | The models support thinking |
| `--start` | Pi starts with this model |

- Give either `--provider` or `--url`. The settings apply to every model named.
- The server fills in what the options leave out, as it does for the questions.
- rho refuses an ID that the server doesn't offer.
- If rho can't reach the server, it needs `--context-window`. It then saves the models, and warns that it didn't check the server.
- `--start` takes one model. That model can be in the file already, and then rho doesn't contact the server.
- Any other use of an ID that is in the file already is an error.
- If anything is refused, nothing is saved.

### Providers that need an API key

`sbx` holds the key, and rho never sees it. See [ADR-011](../decisions/011-profiles-choose-models.md).

```bash
rho model add MODEL_ID --url https://host/v1 --name office --key --context-window 131072
rho profile edit coding --models office/MODEL_ID
rho init --profile coding --update
```

1. `rho model add --key` blocks the provider in the sandboxes that exist, then saves the model. If a block fails, it saves nothing.
2. `sbx` asks for the key, unless it has it already. Without a terminal, rho prints the `sbx` command instead.
3. A project can use the model once its profile lists it and is applied.
4. `rho doctor`, in a project that lists the model, checks that the server accepts the key.

Use a separate key with a low budget. Pi and its extensions can't read the key, but they can spend money with it. A stored key works in every sandbox that can reach the server, including sandboxes that rho didn't make.

- `--key` is never guessed, because a VPN or proxy can refuse requests too. Without it, rho stops with `needs-key`.
- Most of these providers don't list their models without a key. Then rho can't check the ID, and needs `--context-window`.
- More models of a provider that has a key get it too, without `--key`.
- `--start` is refused, because it is for projects without a list. Those never get a model that needs a key.
- The address must use HTTPS, because `sbx` doesn't add keys to plain HTTP requests.
- A server on this machine can use HTTP after a change to `sbx`'s settings. rho prints the command. This hasn't been tested.
- In the wizard, `--key` is refused, because rho can't block the user's sandboxes from there.

### OpenAI's API

Choose "OpenAI's API" in `rho model add`, then enter the key. Without a terminal:

```bash
rho model add --url https://api.openai.com/v1
sbx secret set openai
```

- rho adds every OpenAI chat model that its version of Pi knows, with the right settings and prices. Profiles choose which ones to use.
- To add only some, name them by ID. For a model that Pi doesn't know yet, also give `--context-window`.
- After an update of rho, run it again to add new models.
- The list can have models that your OpenAI account can't use.
- `--key` isn't needed, because rho knows that OpenAI requires one.

### Adding models from another program

`rho model add --json-input` reads a provider and its models from stdin. It needs every setting, so it doesn't contact the server.

```json
{
  "provider": "office",
  "baseUrl": "https://host/v1",
  "models": [
    { "id": "MODEL_ID", "contextWindow": 131072, "maxTokens": 32000, "images": false, "thinking": true }
  ],
  "start": { "provider": "office", "id": "MODEL_ID" }
}
```

- `start` is optional, and says which model Pi starts with.
- `"needsKey": true` is optional, and does what `--key` does.
- rho refuses unknown fields, so it never saves an API key from here.
- `rho model probe <url> --json` gives the URL that works, a name for the provider, and suggested settings.

### Listing models

`rho model list` marks the model that Pi starts with. It also marks models that a server no longer offers. Models that aren't in the file yet are listed separately under each server. If a server can't be reached, rho says so and still lists its models from the file. With `--no-check`, it doesn't ask the servers.

For a provider that needs an API key, it shows whether `sbx` has the key. In `--json`, these fields are `needsKey`, `keyStored`, and `keyCommand` for the `sbx` command. `keyNote` says what else a server on this machine needs.

### Removing a model

`rho model remove` asks first, and never contacts a server.

- Without an ID, it shows a list to choose from, and needs a terminal.
- If several providers have the ID, rho asks which one. `<provider>/<id>` names one directly.
- Removing a provider's last model also removes the provider and its settings.
- If Pi started with the removed model, it starts with the next one in the file.
- Existing sandboxes can still reach a removed provider's address until `rho sandbox reset`.
- rho blocks only providers in `models.json`. After the last model of a provider with a key is removed, rho prints the `sbx` command that deletes the key. A preview has it as `removeKeyCommand`.
- rho names each profile that lists a removed model, and what its projects start with afterwards. A preview has this as `profiles`.
- `--provider` removes a provider with all its models. Its plan has the kind `removeProvider`.

## API keys

| Command | What it does |
| --- | --- |
| `rho key add <name> --host <host...> [--header <name>]` | Add a key for a service that isn't a model |
| `rho key list` | List the keys, whether `sbx` has them, and what needs them |
| `rho key set [name]` | Store or replace a key |
| `rho key remove [name]` | Delete a key |

`sbx` holds every key, and rho never sees one. A name is a provider in `models.json`, or the variable of another key.

- `rho key list` also names the keys that `sbx` has for all sandboxes, but rho doesn't use.
- For a provider, `rho key set` first blocks it in every sandbox whose project doesn't list its models. If a block fails, `sbx` doesn't ask for the key.
- `sbx` asks for the key, and asks again before it replaces or deletes one. So these commands have no `--yes` or `--preview`.
- Without a terminal, rho prints the `sbx` command to use.
- `rho key remove` keeps the models. To remove those too, use `rho model remove --provider`.

### Keys for other services

```bash
rho key add FIRECRAWL_API_KEY --host api.firecrawl.dev
rho profile edit research --keys FIRECRAWL_API_KEY
rho init --profile research --update
```

A skill, script or program in the sandbox then reads the variable, and sends it to the service as usual. It has only a placeholder, which `sbx` replaces with the key on the way out. See [service keys](file-formats.md#service-keys-keysjson).

- Anything in the sandbox can use the key at its hosts. Prefer a key with few permissions and a budget.
- `--header` is needed only if the service reads the key from an unusual header. Without it, `sbx` answers with a 403 that names the header.
- The key works in request headers, including Basic authentication. It doesn't work in a URL, in a request's body or for signed requests.
- After a project drops a key, its sandbox may still reach the key's hosts, without the key. `rho sandbox reset` removes that access too.
- A project that dropped a key could have kept its placeholder. To shut it out, remove the key with `rho key remove`, and add it again.
- `rho key remove` names the profiles and projects that list the key. Those projects can't launch until it is back, or until their list changes.
- rho refuses a key for a model server that needs one, such as `api.openai.com`. Use `rho model add` for that.
- To change a key's hosts or header, remove it and add it again.
- In `--json`, `variable` and `profiles` appear only for these keys. Their `provider` is null.

## Remote MCP servers

| Command | Purpose |
| --- | --- |
| `rho mcp add <name> --url <address> [--header <name>]` | Add a server |
| `rho mcp list` | List the servers in `sbx`, whether each is ready, and the profiles that use it |
| `rho mcp login <name>` | Sign in to a server, for the first time or again |
| `rho mcp remove <name>` | Remove a server, with its login and key |

`sbx` keeps the servers, and their keys and logins. rho never sees a key or login, and chooses which projects get a server:

```bash
rho mcp add notion --url https://mcp.notion.com/mcp
rho profile edit research --mcp-servers notion
rho init --profile research --update
```

- If the server uses OAuth, `sbx` opens the browser to sign in. For a server with a key, give its header, such as `--header Authorization`. `sbx` then asks for the key. `Authorization` gets `Bearer` before the key.
- rho refuses a name that is taken, an address that isn't HTTPS, and one with a user name, a password or a key in it.
- rho removes a new server again if `sbx` would run it on this Mac, or if it is at another host than the address said.
- `rho mcp remove` names the profiles and projects that list the server. Those projects can't launch until it is back, or until their list changes. A sandbox that has the server keeps it until its next launch.
- `add`, `login` and `remove` need a terminal. Without one, rho prints the `sbx` commands to use.
- For other options, such as a client ID, use `sbx mcp add`. rho works with those servers too. See [ADR-014](../decisions/014-rho-adds-remote-mcp-servers.md).
- Anything in the sandbox can use an attached server with your login, and not only Pi. Sign in with an account that has few permissions, if the service offers one.
- A launch attaches the project's servers and detaches all others. If the result isn't right, rho doesn't start Pi.
- A launch stops if a listed server isn't registered.
- It also stops if `sbx` runs the server on this Mac, as with `--command` or `--local`. For a server that needs a command, add a [local one](file-formats.md#local-mcp-server-mcpnamejson) to the library.
- If a server needs a login or a key, the launch says so, and starts Pi without it.
- A sandbox from rho 0.1.2 or earlier could attach any server itself. While `sbx` has any server, a launch refuses such a sandbox. `rho sandbox reset` replaces it, and deletes its sessions.
- `sbx` removes a stored key from most answers, but not from an MCP server's. A server that repeats its key would show it to the sandbox.
- In `--json`, `status` is `ready`, `needs-login`, `needs-key` or `unknown`, and `onHost` is true for a server on this Mac. `host` is where the server is, or null if `sbx` doesn't say.

## Wizard

| Command | What it does |
| --- | --- |
| `rho wizard` | Tell Pi what to change in the library, the profiles or `models.json`, then review it |
| `rho wizard --review-later` | Do the same, but leave the changes for the commands below |
| `rho wizard status` | Say whether the wizard is open, or left changes |
| `rho wizard review` | Show the changes that wait, and their ID |
| `rho wizard save <id>` | Save them, if they are still the ones that the review showed |
| `rho wizard discard` | Delete them |
| `rho wizard finish` | Delete the sandbox that a closed terminal left, and keep the changes |

Pi works on a draft in its own sandbox, and nothing is saved until the user agrees. See [ADR-008](../decisions/008-wizard-works-on-a-draft.md).

1. rho copies the settings to `~/.cache/rho/wizard`, and creates a sandbox that can see only that copy.
2. The user tells Pi what they want, such as "make me a research profile". Pi uses the first model in `models.json` that needs no API key.
3. When the user exits Pi, rho deletes the sandbox and lists the changes.
4. The user saves the changes, shows the full diff, or discards them.

What Pi can do:

- Pi has the `resource`, `profile` and `model` commands. For any other command, it can only tell the user what to run.
- Pi can write or change a resource, such as a skill. rho has no special support for that.
- Pi can give a profile the keys and remote MCP servers that the user already has. It knows only their names, and where each key works. It can't add one, or choose a key's hosts.
- Pi can't see the user's projects or other files, so it can't import from them.

The review:

- New or changed server addresses come first, because Pi sends prompts and code there. So does a placeholder that was removed or changed.
- With them are the profiles that get a model with an API key, another key or a remote MCP server.
- Extensions, workflows, scripts, local MCP servers and packages come next, because they run in later sandboxes.
- Control and invisible characters are shown as codes, such as `<U+202E>`.
- rho refuses a draft that adds a provider with an API key, because nothing has blocked it yet.
- rho refuses a draft that gives a profile a key or remote MCP server which the user doesn't have.
- rho refuses a draft with a symlink, a file that belongs to nothing, or a file that rho can't read.
- If the user changed the same resource, profile or file meanwhile, rho saves nothing.
- The library's Git history has the earlier version of each file. The previous `models.json` is kept as `models.json.bak`, which replaces any older one.
- If the review is cancelled or fails, the draft stays. `rho wizard review` shows it again, and the next `rho wizard` asks before discarding it.
- `review` and `save` refuse while the wizard's sandbox exists. If the terminal was closed while Pi was open, run `rho wizard finish` first. See [ADR-010](../decisions/010-review-the-draft-later.md).

The wizard needs a terminal and a model that works, so add the first model with `rho model add`. Only one wizard can be open at a time.

## Machine

| Command | What it does |
| --- | --- |
| `rho doctor [project]` | Check whether `rho launch` in this folder, or of this project, would give Pi a model that works |

It makes these checks, in this order:

| Check | Fails when | Skipped when |
| --- | --- | --- |
| Platform | This isn't macOS on Apple silicon | |
| Node.js | It is older than `engines` in `package.json` allows | |
| Git | `git --version` doesn't run | |
| `sbx` | It is missing, it can't list its sandboxes, `sbx diagnose` reports a failure, or rho can't read its report | |
| Models | `models.json` is missing, invalid or has no model | |
| Each model server, from this Mac | It gives no valid list of models, or no longer offers a model in the file | Models failed |
| The project's keys | `keys.json` doesn't have one. It warns if `sbx` doesn't have the key. | The project lists none |
| The project's MCP servers | One isn't registered, or runs on this Mac. It warns if one needs a login or a key. | The project lists none |
| MCP access | The sandbox could attach any MCP server itself, and `sbx` has one. Without any, it warns. | The sandbox is newer than rho 0.1.2 |
| Each model server, from this folder's sandbox | The sandbox has the wrong mounts, or the server doesn't answer it with a 2xx status | See below |

The sandbox check is skipped if:

- Git, `sbx` or Models failed.
- It is stopped, and `--no-start` was given.
- The folder isn't in a project, or its workspace has no sandbox.
- The check of that server from this Mac got no valid answer.
- The project lists its models, and none is on that server.

For a provider that needs an API key:

- The check from this Mac is skipped if the server refuses it, because only a sandbox can use the key.
- In a project that lists one of its models, the check from the sandbox uses the key. It fails with the `sbx` command if the server refuses.
- That failed check has `"problem": "key"` in `--json`.
- In any other project, the check passes if the sandbox can't reach the server. Otherwise it warns, and the next launch blocks it.
- If the server lists its models without a key, the check can't show whether the key works, and says so.

Each check is marked `✓` for passed, `!` for a warning, `✗` for failed or `-` for skipped. In `--json`, its `status` is `pass`, `warn`, `fail` or `skip`, and its `group` is `machine`, `models`, `services` or `sandbox`. If a key or MCP server needs a fix, `service` has its `type`, which is `key` or `server`, and its `name`.

- The exit code is 1 if a check failed. Warnings and skipped checks don't count.
- `rho doctor` never creates a sandbox or changes a setting. It can start this folder's sandbox if it is stopped.
- It lists the sandboxes before it runs `sbx diagnose`, so that `sbx` can start its daemon. Otherwise, a daemon that isn't running yet would count as a failure.
- If the sandbox isn't allowed to reach a server yet, that is a warning. This is normal after `rho model add`, and the next `rho launch` allows it.
- Each problem that `sbx diagnose` reports gets its own line, with the hint from `sbx`. That hint can name an `sbx` command.
- Servers are named by provider, host and port. Any username, password or query in `baseUrl` is left out.
