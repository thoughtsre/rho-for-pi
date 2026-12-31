# Install and release

rho is distributed through [GitHub releases](https://github.com/thoughtsre/rho-for-pi/releases), not npm. This needs the repo to be public. Each release has the macOS app and the command line, with the same version.

## Install or update the app

```bash
curl -fsSL https://raw.githubusercontent.com/thoughtsre/rho-for-pi/main/install.sh | sh -s -- --app
```

`install.sh` downloads `rho.dmg` from the latest release, checks its checksum, and copies rho to `/Applications`. If you can't write there, it uses `~/Applications`.

- The app has its own Node.js and its own copy of rho. It needs only Git and `sbx`.
- To update, quit rho and run the command again. The app doesn't update itself.
- To install a certain release, put its version before `sh`, such as `RHO_VERSION=0.2.0 sh -s -- --app`.
- To uninstall, quit rho from the menu bar and delete the app. This keeps `~/.config/rho`.

The app and the command line work on their own or together, because both use `~/.config/rho`.

### Install the app from a browser

1. Download `rho.dmg` from the [latest release](https://github.com/thoughtsre/rho-for-pi/releases/latest), open it, and drag rho to Applications.
2. Open rho. If the release isn't notarised by Apple, macOS says that it can't verify the app. Choose **Done**, not **Move to Trash**.
3. Open System Settings > Privacy & Security, and choose **Open Anyway** next to the message about rho.

A Mac that a company manages may not allow step 3. The command above avoids this, because macOS doesn't check apps that `curl` downloaded in this way.

After an update of an app that isn't notarised, macOS may ask again whether rho can control iTerm.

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

## Sign the app for other Macs

This is optional. With it, macOS opens an app from a browser without the extra steps, and keeps its permissions after an update. It needs a paid Apple Developer account, once for each Mac that makes releases:

1. In Xcode, open Settings > Accounts > Manage Certificates, and add a **Developer ID Application** certificate.
2. Make an app-specific password at [account.apple.com](https://account.apple.com).
3. Save the credentials in the keychain. The command asks for the password:

   ```bash
   xcrun notarytool store-credentials rho-notary --apple-id <your Apple ID> --team-id <your team ID>
   ```

`scripts/release.sh` signs and notarises the app if your keychain has the certificate. Without a certificate it warns you and goes on. With a certificate but no working credentials, it stops at the start.

To build only the app, run `scripts/build-app.sh --dmg`. To sign it, set `APPLE_SIGNING_IDENTITY` to the name of the certificate.

## Licenses in the app

`scripts/build-app.sh` puts the licenses of Node.js, Rust, the crates, the npm packages and the fonts in the app. It stops if one is missing. Copy that license from the crate's repo to `scripts/licenses/<repo name>.txt`, and build again.

## Release

Install [Claude Code](https://code.claude.com/docs), which writes the changelog. Sign in with `gh auth login` and `claude auth login`, commit everything on `main`, then run:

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

Add `--dry-run` to check and build without releasing. It shows the changelog, but doesn't push it.

The script does these steps:

1. Clone the repo into a temporary folder, and run `npm audit` and `npm run check` there, for rho and the app.
2. Have Claude add the version to [CHANGELOG.md](../../CHANGELOG.md), from the commits since the last release. Show the change, ask, then commit it and push `main`.
3. Update the version in `package.json` and `package-lock.json`, commit it, and tag it. The app takes its version from `package.json`.
4. Build the package, and check that it installs and runs.
5. Build the app, and check that its copy of rho runs. With a certificate, sign it and let Apple notarise it.
6. List the commits since the last release, and ask before going on.
7. Push `main` and the tag, then create the GitHub release with that list as its notes.

In step 2, Claude can only read and edit files in the temporary clone. The script stops if it changed anything but the changelog. To run only this part, use `scripts/update-changelog.sh <version>`.

The script stops if `npm audit` reports a vulnerability of any severity, including in the development tools. If the fix is too new to install, see the [dependency rules](requirements.md#dependency-rules).

Your repo and GitHub don't change before you agree in step 2. That step pushes every commit on `main` that isn't on GitHub yet.

If the script stops after step 2, the changelog on GitHub has a version that isn't released. Run the script again for the same version. Claude keeps that section, and adds only what is missing. To change its text yourself, edit it and commit before you run the script.
