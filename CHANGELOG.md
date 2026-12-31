# Changelog

What changed for people who use rho. `scripts/release.sh` adds a section for each release, so don't edit this file in other changes.

## 0.1.2 (2026-12-29)

### Added

- Add an extension or package by its npm name, in the app and with `rho resource add`. If you leave out the version, rho asks npm for the current one and saves that exact version.

## 0.1.1 (2026-12-29)

### Added

- The app contains the licenses of the software in it.

## 0.1.0 (2026-12-29)

The first release.

- **Sandbox:** run Pi in a Docker sandbox that can see only the folder you work in.
- **Library and profiles:** keep skills, extensions, prompts, agents, workflows, scripts and packages in one library, and group them into profiles.
- **Projects:** give each Git repo or plain folder its own copy of a profile. Each Git worktree gets its own sandbox.
- **Sessions:** list and resume earlier sessions.
- **Models:** use an OpenAI-compatible server that you run, or OpenAI's API. `sbx` holds the API keys, and only projects whose profile lists such a model can use it.
- **Wizard:** ask Pi to change your library, profiles or models. You review the changes before rho saves them.
- **`rho doctor`:** find out why Pi can't start or can't reach its model.
- **macOS app:** do all of this in a window and from the menu bar.
