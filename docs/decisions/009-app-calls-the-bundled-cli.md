# ADR-009: The desktop app calls the bundled CLI

**Status**: Accepted
**Status history**:
- 2026-12-28 — Accepted.

**Implementation**: the CLI side is in `src/cli/approval.ts`, `src/core/plan.ts` and `src/core/output.ts`. The app is in `apps/desktop`, and its list of allowed commands in `src-tauri/src/allow.rs`.

## Context

[ADR-002](002-typescript-cli-before-tauri.md) proposed that the desktop app calls the CLI, but left the details open. Two questions need an answer that is hard to change later: where the logic lives, and how the app asks before it deletes or overwrites something.

The CLI asks its questions in a terminal. The app has none, and `--yes` would agree to more than the user saw. For example, Pi could start in a sandbox between the question and the answer.

## Decision

The app ships Node and rho as plain files, and runs `rho` for everything. All logic stays in `src/core`.

- **Output:** the app reads `--json`. With it, an error is printed as `{"error": {"code", "message"}}`. The app uses the code, and shows the message.
- **Previews:** `--preview` prints what a command would do, with an ID, and changes nothing. The ID is a hash of that plan.
- **Approvals:** `--approve <id>` makes the plan again. It acts only if the ID is still the same, and otherwise stops with the code `changed`.
- **Terminal:** Pi always runs in the user's terminal. `rho launch --prepare` does the setup in the app, and `rho launch --prepared` then runs Pi.
- **Rust:** it runs `rho`, opens the terminal, shows files in Finder, and owns the windows and tray icon. It accepts only listed subcommands, as separate arguments.

## Rationale

### Why the existing options fall short

`--yes` agrees to whatever is true when the command runs. Text questions can't be laid out as a dialog without parsing them.

### Why this approach

The app and the CLI can't disagree, because there is one implementation. A plan also has to include everything that the question says, which makes it easy to test.

### Alternatives considered

- **Call `src/core` from the app directly** — needs a Node process that stays open, with its own protocol.
- **Rewrite the logic in Rust** — would mean keeping two implementations of the safety checks.
- **Ship rho as one binary** — is simpler to copy, but `rho wizard` copies rho's files into its sandbox.
- **Lock everything between the preview and the approval** — can't work, because the user can edit the files at any time.

## Consequences

- The `--json` output, plans and error codes are an interface. Changing one can break the app.
- A plan's ID also changes for harmless reasons, such as a sandbox that stopped by itself. The user then has to look again.
- Something can still change in the moment between the check and the action. The window is much shorter than the time that a user takes to answer.
- The app is larger, because it includes Node.
