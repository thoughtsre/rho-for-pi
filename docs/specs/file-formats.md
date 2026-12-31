# File formats

Storing data as JSON is settled. All of the files below are in use. rho's own formats carry a `schemaVersion` and are validated when read. File locations are in the [system overview](../architecture/system-overview.md#storage-on-the-host).

## Models: `models.json`

This is Pi's own format. [`rho model add`](cli.md#adding-models) writes it, and the user can edit it by hand. rho copies it into each sandbox at launch.

```json
{
  "providers": {
    "local": {
      "baseUrl": "https://MODEL_HOST/v1",
      "api": "openai-completions",
      "apiKey": "not-needed",
      "models": [{ "id": "MODEL_ID", "contextWindow": 32768, "maxTokens": 8192 }]
    }
  }
}
```

- A sandbox gets only the models that its project may use, and may reach only their addresses. Without a [list of models](#models-in-a-profile), these are all that need no API key.
- Without a list, Pi starts with the first model in the file that needs no key.
- For a server on this machine, use `host.docker.internal` in `baseUrl`. rho rejects `localhost`, which would mean the sandbox itself.
- `apiKey` is only a placeholder. Pi hides the model when it has no value. Don't put a real key here, because Pi can read this file in the sandbox.
- An `apiKey` that starts with `sbx-` means that the provider needs a key. See [providers that need an API key](#providers-that-need-an-api-key).
- `contextWindow` must match what the server really loads. Pi assumes 128,000 tokens when it is missing, and then compacts too late.
- Pi also accepts a `compat` object for servers that differ from OpenAI's behaviour.

### Providers that need an API key

`sbx` holds the key, and replaces the placeholder as a request leaves the sandbox. `rho model add --key` writes such a provider:

```json
{
  "openai-api": {
    "baseUrl": "https://api.openai.com/v1",
    "api": "openai-responses",
    "apiKey": "sbx-openai-api",
    "models": [{ "id": "MODEL_ID", "contextWindow": 400000, "maxTokens": 32000, "reasoning": true }]
  }
}
```

- After `sbx-`, the placeholder can have only letters, digits, dots, dashes and underscores.
- The placeholder marks the whole server. Another provider with the same host and port needs a key too, even without a placeholder.
- rho blocks the provider in every project that doesn't list one of its models.
- Prefer `rho model add` to adding a placeholder by hand. It blocks the provider in existing sandboxes at once, and not only at their next launch.
- For `api.openai.com`, rho copies `thinkingLevelMap`, `compat` and `cost` from Pi's own list of models.

## Service keys: `keys.json`

`rho key add` writes this file. It says which keys the user has for services other than models. `sbx` holds the keys themselves. See [ADR-013](../decisions/013-profiles-choose-mcp-servers-and-keys.md).

```json
{
  "schemaVersion": 1,
  "keys": [
    {
      "name": "FIRECRAWL_API_KEY",
      "placeholder": "sbx-rho-0123456789abcdef0123456789abcdef",
      "hosts": ["api.firecrawl.dev"]
    }
  ]
}
```

- `name` is the variable that programs in the sandbox read. It has capital letters, digits and underscores.
- `placeholder` is what the variable has there. rho makes it at random, because a sandbox that knows it can use the key. Never put a real key here.
- `hosts` are the only hosts that get the key, always over HTTPS. `*.example.com` covers one level of subdomains and `**.example.com` any number, but neither covers `example.com`.
- `header` is optional. It names the request header, if it isn't one that `sbx` replaces by default, such as `Authorization` or `X-Api-Key`.
- rho refuses hosts as wide as `*` or `*.com`, and any host whose key belongs to a model.
- Only the user can read the file. rho never copies it into a sandbox or the wizard's draft.

## Use-case: `library/use-cases/<name>/use-case.json`

`rho resource add` writes this file. It holds what the resource folders next to it can't show.

```json
{
  "schemaVersion": 1,
  "packages": ["npm:@tintinweb/pi-subagents@0.27.0"],
  "repoLevel": ["skills/init-workflows"]
}
```

- `packages` lists published Pi packages.
- `repoLevel` lists resources that a profile makes repo-level when it first picks them.

### Importing a use-case folder

`rho resource add <folder>` reads these parts of the folder, and lists what it skipped:

| Part | Used for |
| --- | --- |
| `skills/`, `extensions/`, `prompts/`, `agents/`, `workflows/`, `bin/` and `mcp/` | Resources. They can be directly in the folder, or in its `common/` or `pi/` folder. |
| `packages` in `pi/extensions.json` | Packages |
| `repo_level.common` and `repo_level.pi` in `repo-level.json` | Which resources of that folder are repo-level |

- `.git`, `node_modules` and `.DS_Store` are never copied.
- rho refuses symlinks, and one name in both `common/` and `pi/`.
- An extension whose `package.json` lists `dependencies` is skipped, because rho can't install them.
- A local MCP server that rho refuses is skipped too, and so is one in `repo-level.json`.

### Local MCP server: `mcp/<name>.json`

Pi starts a local MCP server itself, inside the sandbox. The file has that server's entry for Pi's `mcp.json`, without its name:

```json
{
  "command": "npx",
  "args": ["-y", "firecrawl-mcp@1.2.3"],
  "env": { "FIRECRAWL_API_KEY": "${FIRECRAWL_API_KEY}" }
}
```

- A launch merges the entry into Pi's `mcp.json` in the sandbox, under the file's name. It keeps the entries that rho didn't add, and takes out those that the project no longer has.
- `${NAME}` takes the value of one of the project's [keys or variables](#keys-and-variables-in-a-profile). If the project has none with that name, the launch says so, and Pi starts without that server.
- The other fields are Pi's own, such as `cwd` and `timeout`.
- The type can only be user-level.

rho refuses:

- An entry with a `url`. Such a server is a remote one.
- A package for `npx`, `bunx` or `uvx` without an exact version.
- A plain value for a variable that looks like a key.
- A file name with anything but letters, digits, dashes and underscores, and the name `mcp-gateway`.

## Profile: `library/profiles/<name>.json`

`rho profile create` and [`rho profile edit`](cli.md#changing-a-profile-with-options) write this file, including its scopes and settings. The user can also edit it by hand.

```json
{
  "schemaVersion": 1,
  "name": "coding",
  "resources": [
    { "resource": "coding/skills/commit", "scope": "user" },
    { "resource": "coding/skills/init-workflows", "scope": "repo" }
  ],
  "packages": ["npm:@tintinweb/pi-subagents@0.27.0"],
  "models": ["openai-api/MODEL_ID", "local/MODEL_ID"],
  "keys": ["FIRECRAWL_API_KEY"],
  "env": { "LOG_LEVEL": "debug" },
  "mcpServers": ["notion"],
  "settings": { "defaultThinkingLevel": "high" }
}
```

- `resource` is the resource's path in the library.
- `scope` is `user` or `repo`. See [key concepts](../architecture/key-concepts.md#scope).
- `packages` lists published Pi packages. They don't have to be in the library.
- `models` is optional. See [models in a profile](#models-in-a-profile).
- `keys` and `env` are optional. See [keys and variables in a profile](#keys-and-variables-in-a-profile).
- `mcpServers` is optional. It lists remote MCP servers, by their names in `sbx`. A project gets only those that it lists.
- `settings` is merged into Pi's own `settings.json`. Each top-level setting replaces Pi's value as a whole.
- `defaultModel` has no effect in `settings`, because rho always names the model when it starts Pi.

rho refuses a profile with any of these:

- A resource that isn't in the library, when the profile is applied.
- Two resources with the same type and name.
- A package without an exact version, or from anywhere but npm.
- `packages`, `defaultProjectTrust` or `sessionDir` inside `settings`. rho couldn't find sessions stored elsewhere.
- An empty `models` list, or one that has a model twice.
- One name in both `keys` and `env`.
- A field that isn't listed here.

### Models in a profile

`models` lists the only models that a project may use, as `<provider>/<id>` from `models.json`. Pi starts with the first one.

- Without the list, a project gets every model that needs no API key.
- A model that needs a key must always be listed.
- If `models.json` no longer has a listed model, rho says so and uses the others. If none is left, the launch stops.

### Keys and variables in a profile

`keys` lists the [service keys](#service-keys-keysjson) that a project may use, by the name of their variable. `env` holds other variables, as plain text.

- Pi gets a variable for each one, in every session. For a key, the variable has the placeholder.
- A project gets only the keys that it lists. If `keys.json` doesn't have one of them, the launch stops.
- `env` can't have a name that looks like a key, such as `*_KEY` or `*_TOKEN`, because Git keeps the history of profiles.
- Neither can have `PATH`, `HOME`, `PI_CODING_AGENT_*` or `*_PROXY`, because the sandbox needs those.

## Project: `projects/<id>/project.json`

```json
{
  "schemaVersion": 1,
  "id": "my-app-7f3c2a",
  "folder": "/Users/me/code/my-app",
  "profile": "coding",
  "packages": ["npm:@tintinweb/pi-subagents@0.27.0"],
  "models": ["openai-api/MODEL_ID", "local/MODEL_ID"],
  "settings": { "defaultThinkingLevel": "high" }
}
```

- `id` is the folder's name and a short hash of its path. It must match the name of the folder that holds `project.json`.
- `folder` is the main repo folder, or the plain folder where `rho init` ran. It must be an absolute path. For the worktrees of a bare repo, it is the bare repo's folder.
- If you move the repo or folder, change `folder` to the new path. rho then creates a new sandbox, because sandboxes are tied to the workspace path.
- Worktrees and sandboxes are not listed here. rho gets worktrees from Git, and builds each sandbox name from the project ID and the workspace path.
- Past sessions are not listed here. They live in the sandbox.

These fields are optional:

- `profile` names the profile that was applied last. Nothing syncs with it.
- `packages`, `models`, `keys`, `env`, `mcpServers` and `settings` work as they do in a profile, with the same rules.

### Resource folders

`skills/`, `extensions/`, `prompts/`, `agents/`, `workflows/` and `bin/` sit next to `project.json`. A profile fills them, and the user can add to them by hand. rho copies them into the sandbox at every launch. `mcp/` is there too, and rho [merges it](#local-mcp-server-mcpnamejson) instead.

- Copy items in, rather than linking to them. A symlink to another host folder won't work in the sandbox.
- rho refuses to launch with an extension whose `package.json` lists `dependencies`, because it can't install them.
- Don't put a Git repo inside these folders. rho can't keep a history of its files, so it refuses to apply a profile.
