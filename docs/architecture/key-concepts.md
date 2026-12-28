# Key concepts

## Library

The user's collection of skill and extension templates. It starts empty. The user adds items by hand, and rho versions them with Git.

## Profile

A template for a kind of work, such as coding or research. It picks items from the library, sets the scope of each one, and adds Pi settings.

Two examples:

- **Research:** a web search extension and a few reading skills. Pi has no built-in web search, so it has to come from an extension or an MCP server.
- **Coding:** no web search, the user's coding skills, some repo-level workflows, and published Pi packages.

## Project

A profile applied to real folders. It holds its own copy of the skills, extensions and settings, plus its mounts and past sessions.

The copy is a fork. After creation, nothing syncs between the project and its profile. See [ADR-001](../decisions/001-project-copies-are-forks.md).

## Session

One run of Pi in a sandbox, started from a project. It is new or resumed. Session files live on the host, so they should outlast the sandbox.

## Scope

Where a project's copy of a skill or extension goes.

| Scope | Location | Versioned by |
| --- | --- | --- |
| User-level | The project's `agent/` folder in rho's storage | rho |
| Repo-level | `.pi/skills/` or `.pi/extensions/` in the project's repo | That repo's own Git |

User-level items are available inside the sandbox only. They are never installed into the host's own Pi setup.

## Sandbox

The `sbx` virtual machine that Pi runs in. Each project has one and reuses it. It can be deleted and recreated, so nothing that matters is stored only inside it.

## Model server

The OpenAI-compatible endpoint that Pi uses. It belongs to the machine, not to a profile or project, so its address is set once for all projects.
