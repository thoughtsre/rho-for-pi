# ADR-010: The wizard's changes can be reviewed after its terminal closes

**Status**: Accepted
**Status history**:
- 2026-12-28 — Accepted. Extends [ADR-008](008-wizard-works-on-a-draft.md).

**Implementation**: `rho wizard --review-later`, and `rho wizard status|review|save|discard|finish`

## Context

In [ADR-008](008-wizard-works-on-a-draft.md), one process makes the draft, runs Pi and asks the user about the changes. The desktop app shows the review itself, while Pi runs in a terminal. So the review needs to work in another process, and after the first one ended.

## Decision

`rho wizard --review-later` ends after Pi, and leaves the draft. Separate commands then review, save or discard it. `rho wizard` on its own still does both parts.

- **The settings from before** are kept in `~/.cache/rho/wizard-before`. The sandbox can't see that folder. It appears only once the draft is complete.
- **A review needs the sandbox to be gone.** While it exists, `review` and `save` refuse, because Pi could still change the draft.
- **`save` needs the ID of a review.** The ID is a hash of every changed file, before and after. A draft that changed since then isn't saved.
- **`review` returns every changed file,** including any that no listed change describes. It says how many lines it left out of a very long one.
- **A closed terminal** leaves the sandbox behind. `finish` deletes it and keeps the draft. It refuses while a terminal is attached.

The other rules of ADR-008 stay the same.

## Rationale

### Why this approach

The review compares files, so it doesn't matter which process does it. Keeping the earlier settings also means that a cancelled review can be continued later.

### Alternatives considered

- **Keep the first process waiting for the app** — loses the draft's context if the user closes the terminal.
- **Compare the draft with the settings as they are now** — would show the user's own later edits as Pi's changes.
- **Save without an ID** — could save a draft that the user never saw.

## Consequences

- The cache holds a copy of `models.json` and the library until the draft is saved or discarded. Only the user can read the folder with the earlier settings.
- A draft can wait for days. If the user edits the same things meanwhile, it can only be discarded.
- A draft from before this change has no earlier settings, so it can only be discarded.
