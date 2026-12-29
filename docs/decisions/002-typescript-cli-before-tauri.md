# ADR-002: Build a TypeScript CLI before the Tauri app

**Status**: Accepted
**Status history**:
- 2026-12-28 — Accepted (recorded from the project brief)

**Implementation**: both are built. [ADR-009](009-app-calls-the-bundled-cli.md) covers how the app uses the CLI.

## Context

rho needs a command line interface and, eventually, a desktop app. macOS is the first target, and Linux should stay possible.

## Decision

Write rho in TypeScript. Build the CLI first, and add a Tauri desktop app later.

## Rationale

### Why starting with the desktop app falls short

The risky parts are profiles, the sandbox and launching Pi. None of them need a window, so starting with one would delay testing them.

### Why this approach

The CLI tests the risky parts directly. Tauri runs on both macOS and Linux, so the later app doesn't rule Linux out.

### Alternatives considered

- **Build the desktop app first** — gives a visual interface sooner, but adds UI work before the launch is proven.
- **A macOS-only app** — could fit the first platform closely, but would rule out Linux.

## Consequences

- The first version is for people comfortable in a terminal.
- Tauri's own backend is Rust. The app needs a way to use the TypeScript logic, or that logic would be written twice.
- The proposed answer is to bundle the CLI with the app and call it, which makes the CLI's `--json` output an interface to keep stable.
- Bundling a Node.js program adds a packaging step to the desktop app.
