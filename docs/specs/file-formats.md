# File formats

Storing data as JSON is settled. `models.json` and `project.json` are in use. Profiles are proposed. rho's own formats carry a `schemaVersion` and are validated when read. File locations are in the [system overview](../architecture/system-overview.md#storage-on-the-host).

## Models: `models.json`

This is Pi's own format. The user creates it, and rho copies it into each sandbox at launch.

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

- rho uses the first model in the file, and allows every provider's address in the sandbox.
- For a server on this machine, use `host.docker.internal` in `baseUrl`. rho rejects `localhost`, which would mean the sandbox itself.
- `apiKey` is a placeholder. Pi hides the model when it has no value. Don't put a real key here, because Pi can read this file in the sandbox.
- `contextWindow` must match what the server really loads. Pi assumes 128,000 tokens when it is missing, and then compacts too late.
- Pi also accepts a `compat` object for servers that differ from OpenAI's behaviour.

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
- `settings` is merged into Pi's own `settings.json`.
- `network.allow` lists hosts to allow for the sandbox, in addition to the model server. The machine-wide `sbx` policy may already allow others.

## Project: `projects/<id>/project.json`

```json
{
  "schemaVersion": 1,
  "id": "my-app-7f3c2a",
  "folder": "/Users/me/code/my-app"
}
```

- `id` is the folder's name and a short hash of its path. It must match the name of the folder that holds `project.json`.
- `folder` is the main repo folder, or the plain folder where `rho init` ran. It must be an absolute path. For the worktrees of a bare repo, it is the bare repo's folder.
- If you move the repo or folder, change `folder` to the new path. rho then creates a new sandbox, because sandboxes are tied to the workspace path.
- Worktrees and sandboxes are not listed here. rho gets worktrees from Git, and builds each sandbox name from the project ID and the workspace path.
- Past sessions are not listed here. They live in the sandbox.

Two fields are proposed, for when profiles are built. `createdFromProfile` is a label that nothing reads to sync. `network.allow` works as it does in a profile.

### Skills and extensions

These sit next to `project.json`, and are filled by hand for now:

- `skills/<name>/SKILL.md`
- `extensions/<name>/index.ts`

rho copies both folders into the sandbox at every launch.

- Copy items in, rather than linking to them. A symlink to another host folder won't work in the sandbox.
- rho refuses an extension whose `package.json` lists `dependencies`, because it can't install npm packages yet.
