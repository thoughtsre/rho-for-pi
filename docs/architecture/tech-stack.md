# Tech stack

What to install, and the versions checked, are in the [requirements](../setup/requirements.md).

| Area | Choice |
| --- | --- |
| Language | TypeScript |
| Runtime | Node.js |
| Sandbox | Docker's `sbx` |
| Package manager | npm |
| Code layout | The CLI in `src/core` and `src/cli`, and the app in `apps/desktop` with its own packages |
| Interfaces | Command line, and a macOS app |
| App | Tauri, with React, Vite and a thin layer of Rust |
| First platform | macOS on Apple silicon, with Linux kept possible |
| Model access | Any OpenAI-compatible endpoint, with `sbx` holding its API key if it needs one |
| Data storage | JSON files in `~/.config/rho`, no database |
| Versioning of rho's data | Git |
| Tests | Vitest, with Testing Library for the app, and `cargo test` for Rust |
| Linting and formatting | Biome, with `rustfmt` and Clippy for Rust |
| CLI argument parsing | Commander |
| CLI questions | Clack (`@clack/prompts`) |

The app calls the CLI, as [ADR-009](../decisions/009-app-calls-the-bundled-cli.md) describes. The sandbox is covered in [ADR-003](../decisions/003-sbx-as-the-sandbox.md).
