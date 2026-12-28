# ADR-001: Project copies are forks

**Status**: Accepted. The rule that a profile never reaches an existing project is superseded by [ADR-007](007-reapply-a-profile-on-request.md).
**Status history**:
- 2026-12-28 — Accepted (recorded from the project brief)
- 2026-12-28 — Partly superseded by ADR-007

**Implementation**: `rho init`

## Context

A profile is a template for a kind of work. Creating a project from one gives the project its own skills, extensions and settings. rho needs a rule for what happens when the template or the copy later changes.

## Decision

Creating a project copies everything from the profile. After that, nothing syncs in either direction. Editing a template affects new projects only.

## Rationale

### Why syncing falls short

Pi can edit a project's skills while it works, so copies are expected to differ from their templates. Syncing would then need drift checks, conflict handling and update prompts.

### Why this approach

A project keeps working the way it was set up, whatever happens to its template. Changes made inside a sandbox stay in that project and can't reach the library.

### Alternatives considered

- **Sync from template to project** — spreads improvements to existing projects, but can overwrite or conflict with a project's own changes.
- **Push from project to template** — keeps useful edits, but lets content changed in a sandbox reach other projects.
- **Reference library items without copying** — avoids duplicates, but every library edit would change existing projects.

## Consequences

- rho has no drift checks, update prompts or "push back to template" feature.
- A fix to a template doesn't reach existing projects. The user has to repeat it in each one.
- Copies use more disk space and will diverge over time.
- `createdFromProfile` in `project.json` is a label only.
- The model server's address is machine setup, not template content. Writing it to every project at launch doesn't break this rule.
