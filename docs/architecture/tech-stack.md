# Tech stack

What to install, and the versions checked, are in the [requirements](../setup/requirements.md).

| Area | Choice |
| --- | --- |
| Language | TypeScript |
| Runtime | Node.js |
| Sandbox | Docker's `sbx` |
| Package manager | npm |
| Code layout | One package, with `src/core` and `src/cli` |
| First interface | Command line |
| Later interface | Tauri desktop app, with a React UI |
| First platform | macOS on Apple silicon, with Linux kept possible |
| Model access | Any OpenAI-compatible endpoint the user runs |
| Data storage | JSON files in `~/.config/rho`, no database |
| Versioning of rho's data | Git |
| Tests | Vitest |
| Linting and formatting | Biome |
| CLI argument parsing | Commander |
| CLI questions | Clack (`@clack/prompts`) |

The order of the CLI and the desktop app is covered in [ADR-002](../decisions/002-typescript-cli-before-tauri.md). The sandbox is covered in [ADR-003](../decisions/003-sbx-as-the-sandbox.md).
