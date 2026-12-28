# ADR-006: The library holds resources, grouped by use-case

**Status**: Accepted
**Status history**:
- 2026-12-28 — Accepted

**Implementation**: `rho resource` and `rho profile`

## Context

The first design had a library of skills and extensions in two flat folders. Real setups have more parts. A coding workflow can need skills, agents, workflow scripts, prompts, a helper script and a published Pi package, and they only work together.

Whether to group such parts was an open question, under the name "packs".

## Decision

Everything a profile can pick is a **resource**. There are seven types: skill, extension, prompt, agent, workflow, script and package. The library groups resources by **use-case**, such as `coding`. A resource is named by its path, such as `coding/skills/commit`.

- `rho resource add` imports one resource or a whole use-case folder.
- A profile picks resources one by one, from any use-cases. Typing a use-case name picks all of it.
- A package is an npm name with an exact version. rho records it, and Pi installs it inside the sandbox.

## Rationale

### Why two flat folders fall short

They leave out most of what a workflow needs. With several kinds of work in one list, it is also hard to see which parts belong together.

### Why this approach

A use-case is only a folder, so it adds no format or rules beyond a small `use-case.json`. It matches how existing skill repos are laid out, so they can be imported as they are.

### Alternatives considered

- **Packs that are installed as one unit** — keep parts together, but don't let a profile leave one out.
- **Tags on resources** — allow several groups per resource, but need metadata that files such as `SKILL.md` don't have.
- **Only published Pi packages** — reuse Pi's own format, but require publishing personal files, and don't cover agents or scripts.

## Consequences

- All resource types are defined in one table, in `src/core/resources.ts`.
- Two use-cases can have resources with the same name, but one profile can't pick both. Pi has one folder per type.
- Picking part of a use-case can leave out something that the rest needs. rho doesn't check this.
- Agents and workflows need the `pi-subagents` package.
- rho never downloads or runs a package on the host.
