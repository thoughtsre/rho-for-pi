# Install and release

rho is distributed through [GitHub releases](https://github.com/thoughtsre/rho-for-pi/releases), not npm. This needs the repo to be public. Each release has the macOS app and the command line, with the same version.

## Install or update the app

Download `rho.dmg` from the [latest release](https://github.com/thoughtsre/rho-for-pi/releases/latest), open it, and drag rho to Applications.

- The app has its own Node.js and its own copy of rho. It needs only Git and `sbx`.
- To update, do the same again. The app doesn't update itself.
- To uninstall, quit rho from the menu bar and delete the app. This keeps `~/.config/rho`.

The app and the command line work on their own or together, because both use `~/.config/rho`.

## Install or update the command line

```bash
curl -fsSL https://raw.githubusercontent.com/thoughtsre/rho-for-pi/main/install.sh | sh
```

`install.sh` downloads the latest release, checks its checksum, and installs it with `npm install --global`. The package contains its dependencies, in the versions from `package-lock.json`, so npm downloads nothing else.

- Run it again to update. rho doesn't update itself.
- To install a certain release, put its version before `sh`, such as `RHO_VERSION=0.1.0 sh`.
- It stops if the Mac or Node.js isn't supported. The minimum Node version comes from `engines` in the release's `package.json`.
- It only warns if Git or `sbx` is missing. See the [requirements](requirements.md#to-run-rho).
- Run `rho doctor` after installing or updating, to check that everything works together.
- To uninstall, run `npm rm --global rho-for-pi`. This keeps `~/.config/rho`.

## Prepare this Mac for releasing

macOS refuses to open a downloaded app unless Apple has checked it. This needs a paid Apple Developer account, once for each Mac that makes releases:

1. In Xcode, open Settings > Accounts > Manage Certificates, and add a **Developer ID Application** certificate.
2. Make an app-specific password at [account.apple.com](https://account.apple.com).
3. Save the credentials in the keychain. The command asks for the password:

   ```bash
   xcrun notarytool store-credentials rho-notary --apple-id <your Apple ID> --team-id <your team ID>
   ```

`scripts/release.sh` stops at the start if either is missing. A dry run works without them.

To build only the app, run `scripts/build-app.sh --dmg`. Without a certificate, the result opens only on the Mac that built it.

## Release

Sign in with `gh auth login`, commit everything on `main`, then run:

```bash
nvm use
scripts/release.sh
```

| Command | Version after 0.1.0 |
| --- | --- |
| `scripts/release.sh` | 0.1.1 |
| `scripts/release.sh minor` | 0.2.0 |
| `scripts/release.sh major` | 1.0.0 |
| `scripts/release.sh 0.5.0` | 0.5.0 |

Add `--dry-run` to check and build without releasing.

The script does these steps:

1. Clone the repo into a temporary folder, and run `npm audit` and `npm run check` there, for rho and the app.
2. Update the version in `package.json` and `package-lock.json`, commit it, and tag it. The app takes its version from `package.json`.
3. Build the package, and check that it installs and runs.
4. Build and sign the app, check that its copy of rho runs, and let Apple notarise it.
5. List the commits since the last release, and ask before going on.
6. Push `main` and the tag, then create the GitHub release with that list as its notes.

The script stops if `npm audit` reports a vulnerability of any severity, including in the development tools. If the fix is too new to install, see the [dependency rules](requirements.md#dependency-rules).

Your repo and GitHub don't change before step 6. That step pushes every commit on `main` that isn't on GitHub yet.
