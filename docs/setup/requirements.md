# Requirements

"Checked with" is the version on the first development machine on 28 December 2026. It isn't a minimum.

## To run rho

| Requirement | Used for | Checked with | Notes |
| --- | --- | --- | --- |
| macOS on Apple silicon | First supported platform | macOS 26.5.2 | `sbx` needs macOS 14 or later |
| [Docker Sandboxes (`sbx`)](https://docs.docker.com/sandboxes-cli/install/) | Running Pi in a sandbox | 0.57.0 | Needs a Docker sign-in, but not Docker Desktop |
| Git | Versioning rho's data | 2.50.1 | |
| Node.js | Running the CLI | 26.3.0 | `install.sh` requires 26.15.0, from `engines` in `package.json`. Older versions are untested. Development uses the version in `.nvmrc`. |
| OpenAI-compatible model server | The model Pi uses | A server on another machine, through Tailscale | Any server the user runs |

After installing `sbx`, sign in and check the version:

```bash
sbx login
sbx version
```

Once rho is installed, `rho doctor` checks these requirements. Run it again after updating macOS, Node.js, Git or `sbx`.

Pi doesn't need to be installed on the host. It comes with Docker's `sbx/pi` image.

Linux isn't supported yet. For later, Docker supports `sbx` on Ubuntu 24.04 or newer, with KVM.

## To develop rho

| Requirement | Used for | Status |
| --- | --- | --- |
| TypeScript | All of rho's own code | Settled |
| nvm | Installing the pinned Node version | Settled |
| npm | Installing dependencies and running scripts | Settled |
| Vitest | Tests | Settled |
| Biome | Linting and formatting | Settled |
| Commander | CLI argument parsing | Settled |
| Clack | CLI questions | Settled |

npm comes with Node. TypeScript, Vitest, Biome, Commander and Clack are project dependencies, so `npm ci` installs them.

Install and select the Node version in `.nvmrc`:

```bash
nvm install
nvm use
```

### Dependency rules

The repo's `.npmrc` sets these for direct and indirect dependencies:

| Setting | Effect |
| --- | --- |
| `save-exact=true` | Direct dependencies are saved as exact versions, not ranges |
| `min-release-age=14` | npm picks only versions published more than 14 days ago |
| `ignore-scripts=true` | Dependencies can't run install scripts. Our own `pre` and `post` scripts don't run either. |
| `engine-strict=true` | npm refuses to install if the Node or npm version is outside `engines` |

- Commit `package-lock.json`. It pins the indirect dependencies.
- Use `npm ci` to install from the lockfile. Use `npm install` only to add or update a dependency.
- `engines` in `package.json` requires npm 11.21.3 or later. An npm that doesn't know `min-release-age` can't enforce it.
- List every package under `dependencies` in `bundleDependencies` too. A release has no lockfile, so without this users could get newer versions than the ones we checked.
- Apply the same 14-day rule when changing `.nvmrc`.

A security fix may be newer than 14 days. In that case, ask before making an exception, then exempt only that package with `min-release-age-exclude`. Remove the exemption once the fix is old enough.

These rules cover rho's own dependencies. They don't apply to Pi packages installed inside a sandbox.

## To develop the desktop app

`npm run check` needs these too, because it also checks the app.

| Requirement | Used for | Checked with |
| --- | --- | --- |
| Xcode Command Line Tools | Linking the app | |
| [rustup](https://rustup.rs) | Installing Rust, in the version that `rust-toolchain.toml` pins | Rust 1.100.1 |
| Tauri, React and Vite | The app | Pinned in `apps/desktop/package.json` and `Cargo.toml` |

```bash
npm ci --prefix apps/desktop
```

- `apps/desktop/.npmrc` has the same [dependency rules](#dependency-rules) as the repo.
- For Rust, `src-tauri/.cargo/config.toml` also makes Cargo pick only versions published more than 14 days ago. Commit `Cargo.lock`, and build with `--locked`.
- Cargo runs its dependencies' build scripts. It has no option like npm's `ignore-scripts`.

## Version notes

Check these again before relying on them, because Pi and `sbx` release often.

- **Pi:** the npm package is `@earendil-works/pi-coding-agent`. Version 1.12.0 needs Node 22.19 or later, which matters inside the sandbox.
- **Pi image:** rho pins Docker's `sbx/pi` image to an exact version and digest in `src/core/sbx.ts`. Run the end-to-end flow again after changing it. Existing sandboxes keep their old image until they are recreated.
- **Older image name:** Pi's own docs still show `sbx/pi-kit`.
- **Kits:** `sbx` 0.57.0 deprecated kit formats 1 and 2. If rho needs its own kit, use version 3.
