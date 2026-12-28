# Tech stack

## Settled

| Area | Choice |
| --- | --- |
| Language | TypeScript |
| First interface | Command line |
| Later interface | Tauri desktop app |
| First platform | macOS on Apple silicon, with Linux kept possible |
| Model access | Any OpenAI-compatible endpoint the user runs |
| Versioning of rho's data | Git |

The order of the CLI and the desktop app is covered in [ADR-002](../decisions/002-typescript-cli-before-tauri.md).

Docker's `sbx` is the chosen sandbox, provided the [launch test](../setup/launch-test.md) passes. It gets an ADR once the test has a result.

## Proposed

| Area | Proposal |
| --- | --- |
| Runtime | Node.js |
| Data storage | JSON files on disk, no database |
| Repo layout | A workspace with `packages/core`, `packages/cli` and, later, `apps/desktop` |
| Package manager | pnpm workspaces |
| Tests | Vitest |
| Linting and formatting | Biome |
| CLI argument parsing | Commander |

The UI framework inside the Tauri app is undecided and can wait until that work starts.

## External tools

Checked against the documentation on 28 December 2026. Check again before relying on a version or flag.

- **Pi:** the npm package is `@earendil-works/pi-coding-agent`. Version 1.12.0 needs Node 22.19 or later.
- **`sbx` on macOS:** needs Apple silicon, macOS 14 or later, and a Docker sign-in. It doesn't need Docker Desktop.
- **`sbx` on Linux:** Docker supports Ubuntu 24.04 or later, with KVM.
- **Pi image:** Docker publishes `sbx/pi`. Pi's own docs still show an older name, `sbx/pi-kit`.
- **Kits:** `sbx` 0.57.0 deprecated kit formats 1 and 2. If rho needs its own kit, use version 3.
