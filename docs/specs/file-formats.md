# File formats

Storing data as JSON is settled. The fields below are proposed. Each file carries a `schemaVersion` and is validated when read. File locations are in the [system overview](../architecture/system-overview.md#storage-on-the-host).

## Machine settings: `config.json`

```json
{
  "schemaVersion": 1,
  "providers": {
    "local": {
      "url": "https://MODEL_HOST/v1",
      "api": "openai-completions",
      "models": [{ "id": "MODEL_ID", "contextWindow": 32768, "maxTokens": 8192 }]
    }
  },
  "defaultModel": "local/MODEL_ID"
}
```

- `providers` is a map, so adding a provider means adding an entry.
- `url` is the server's address as seen from the host. It can be a `localhost` address or any other host.
- `contextWindow` must match what the server really loads. Pi assumes 128,000 tokens when it is missing, and then compacts too late.
- This file never holds an API key.

## Profile: `library/profiles/<name>.json`

```json
{
  "schemaVersion": 1,
  "name": "coding",
  "skills": [
    { "name": "commit", "scope": "user" },
    { "name": "init-workflows", "scope": "repo" }
  ],
  "extensions": [{ "name": "my-extension", "scope": "user" }],
  "packages": ["npm:@tintinweb/pi-subagents@0.27.0"],
  "settings": { "defaultThinkingLevel": "medium" },
  "network": { "allow": ["registry.npmjs.org"] }
}
```

- `scope` is `user` or `repo`. See [key concepts](../architecture/key-concepts.md#scope).
- `packages` lists published Pi packages, always pinned to an exact version.
- `settings` is merged into Pi's own `settings.json`. rho also sets `defaultProjectTrust` to `always` there, so that repo-level items load.
- `network.allow` lists hosts to allow for the sandbox, in addition to the model server. The machine-wide `sbx` policy may already allow others.

## Project: `projects/<id>/project.json`

```json
{
  "schemaVersion": 1,
  "id": "my-app-7f3k",
  "createdFromProfile": "coding",
  "folder": "/Users/me/code/my-app",
  "mounts": [{ "path": "/Users/me/data", "readOnly": true }],
  "network": { "allow": ["registry.npmjs.org"] }
}
```

- `createdFromProfile` is a label only. Nothing reads it to sync.
- `folder` is the main repo folder, or the plain folder where `rho init` ran.
- Worktrees and sandboxes are not listed here. rho gets worktrees from Git, and builds each sandbox name from the project ID and the workspace path.
- Past sessions are not listed here. rho reads them from the files in `sessions/`.

## Generated: `projects/<id>/agent/models.json`

This is Pi's own format. rho writes it at launch from `config.json`, so it shouldn't be edited by hand.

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

- `baseUrl` comes from `url`. For a `localhost` server, rho replaces the host with `host.docker.internal`.
- `apiKey` is a placeholder. Pi hides the model when it has no value.
- Pi also accepts a `compat` object for servers that differ from OpenAI's behaviour. `config.json` has no field for it yet. The launch test didn't need one, so add it only when a server requires it.
