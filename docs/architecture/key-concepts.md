# Key concepts

## Library

The user's collection of resources. It starts empty. The user adds to it with `rho resource add`, and rho versions it with Git.

## Resource

Anything that a profile can pick. See [ADR-006](../decisions/006-library-of-resources-by-use-case.md).

| Type | Folder | What it is |
| --- | --- | --- |
| Skill | `skills/` | A folder with a `SKILL.md` |
| Extension | `extensions/` | The user's own `.ts` or `.js` file, or a folder with an `index.ts` or `index.js` |
| Prompt | `prompts/` | A `.md` file that becomes a slash command |
| Agent | `agents/` | A `.md` file for the `pi-subagents` package |
| Workflow | `workflows/` | A `.js` file for the `pi-subagents` package |
| Script | `bin/` | A helper that skills or workflows run |
| MCP | `mcp/` | A `.json` file with the command of a local MCP server, which runs in the sandbox |
| Package | none | A published Pi package, as an npm name and exact version. Pi installs it in the sandbox. |

A folder with a `package.json` that names its `pi.extensions` is also an extension. An extension that is published on npm is stored as a package.

## Use-case

A group of resources in the library for one kind of work, such as `coding`. A resource is named by its path there, such as `coding/skills/commit`.

## Profile

A template for a kind of work, such as coding or research. It picks resources from one or more use-cases, sets the scope of each one, and adds Pi settings. It can also list the models, service keys and remote MCP servers that its projects may use.

A profile needs only a name. Without resources, its projects run plain Pi.

Two examples:

- **Research:** a web search extension and a few reading skills. Pi has no built-in web search, so it has to come from an extension or an MCP server.
- **Coding:** no web search, the user's coding skills, some repo-level workflows, and published Pi packages.

## Project

A profile applied to one Git repo or one plain folder. It holds its own copies of the resources and settings, plus its past sessions. A project can also have no profile, and be filled by hand. In a repo, it covers every worktree. Git is encouraged but not required, so a research folder works too.

The copy is a fork, so nothing syncs between the project and its profile. The user can apply a profile again with `rho init`. See [ADR-001](../decisions/001-project-copies-are-forks.md) and [ADR-007](../decisions/007-reapply-a-profile-on-request.md).

## Workspace

The folder a session works in. It is the main repo folder, one of its Git worktrees, or a plain folder. Only a project in a Git repo can have several. See [ADR-004](../decisions/004-project-per-repo-sandbox-per-worktree.md).

## Session

One run of Pi in a sandbox, started from a project. It is new or resumed. Sessions live in the sandbox, so deleting the sandbox deletes them.

## Scope

Where a project's copy of a resource goes. Packages are always user-level.

| Scope | Location | Versioned by |
| --- | --- | --- |
| User-level | The project's folder in rho's storage, copied into the sandbox at launch | rho |
| Repo-level | The same folders inside `.pi/` in the repo or plain folder | The repo's own Git, or nothing in a plain folder |

User-level resources are available inside the sandbox only. They are never installed into the host's own Pi setup.

## Sandbox

The `sbx` virtual machine that Pi runs in. Each workspace has one and reuses it, so a sandbox is identified by its project and workspace together. Only the workspace is mounted in it. See [ADR-005](../decisions/005-mount-only-the-workspace.md).

## Model provider

An entry in `models.json`: a name, the address of an OpenAI-compatible server, and the models to use from it. It is set once for all projects. A profile can list the models that its projects may use, and must do so for a provider that needs an API key.

A **server** is what answers at a provider's address.

## MCP server

A server that gives Pi more tools, over the Model Context Protocol.

- **Local:** a command that Pi runs in the sandbox. It is a resource in the library.
- **Remote:** a server on the internet, which the user registers with `sbx`. The sandbox reaches it through the `sbx` **gateway**, which adds the key or login. A project gets only the ones that its profile listed.

## Service key

An API key for something other than a model, such as a search service. `sbx` holds the key. A program in the sandbox gets a **placeholder** in an environment variable, and the `sbx` proxy replaces it with the key in requests to the service's hosts. A project gets only the keys that its profile listed. See [ADR-013](../decisions/013-profiles-choose-mcp-servers-and-keys.md).
