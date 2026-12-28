# Key concepts

## Library

The user's collection of skill and extension templates. It starts empty. The user adds items by hand, and rho versions them with Git.

## Profile

A template for a kind of work, such as coding or research. It picks items from the library, sets the scope of each one, and adds Pi settings.

Two examples:

- **Research:** a web search extension and a few reading skills. Pi has no built-in web search, so it has to come from an extension or an MCP server.
- **Coding:** no web search, the user's coding skills, some repo-level workflows, and published Pi packages.

## Project

A profile applied to one Git repo or one plain folder. It holds its own copy of the skills, extensions and settings, plus its past sessions. In a repo, it covers every worktree. Git is encouraged but not required, so a research folder works too.

The copy is a fork. After creation, nothing syncs between the project and its profile. See [ADR-001](../decisions/001-project-copies-are-forks.md).

## Workspace

The folder a session works in. It is the main repo folder, one of its Git worktrees, or a plain folder. Only a project in a Git repo can have several. See [ADR-004](../decisions/004-project-per-repo-sandbox-per-worktree.md).

## Session

One run of Pi in a sandbox, started from a project. It is new or resumed. Sessions live in the sandbox, so deleting the sandbox deletes them.

## Scope

Where a project's copy of a skill or extension goes.

| Scope | Location | Versioned by |
| --- | --- | --- |
| User-level | The project's folder in rho's storage, copied into the sandbox at launch | rho |
| Repo-level | `.pi/skills/` or `.pi/extensions/` in the repo or plain folder | The repo's own Git, or nothing in a plain folder |

User-level items are available inside the sandbox only. They are never installed into the host's own Pi setup.

## Sandbox

The `sbx` virtual machine that Pi runs in. Each workspace has one and reuses it, so a sandbox is identified by its project and workspace together. Only the workspace is mounted in it. See [ADR-005](../decisions/005-mount-only-the-workspace.md).

## Model server

The OpenAI-compatible endpoint that Pi uses. It belongs to the machine, not to a profile or project, so its address is set once for all projects.
