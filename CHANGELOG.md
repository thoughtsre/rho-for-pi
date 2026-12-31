# Changelog

What changed for people who use rho. `scripts/release.sh` adds a section for each release, so don't edit this file in other changes.

## 0.2.0 (2026-12-31)

**After updating:** if `sbx` has any MCP server, rho won't launch Pi in a sandbox from an earlier version. Run `rho sandbox reset` for each of these, or reset them in the app. This deletes the sandbox's sessions and anything installed in it.

### Added

- **API keys for other services:** give a profile's projects a key for a service such as Firecrawl, with `rho key add` or on the app's new **Services** screen. `sbx` holds the key, and the sandbox gets only a placeholder.
- **Remote MCP servers:** add, sign in to and remove them with `rho mcp`, or on the **Services** screen. `sbx` holds their keys and logins. A project gets only the servers that its profile lists.
- **Local MCP servers:** add one to the library from an npm package with an exact version, or from a JSON file. It runs in the sandbox, not on your Mac.
- **Variables:** a profile can set plain environment variables for Pi, in the app or with `--env`.
- The wizard can give a profile the keys and remote MCP servers that you already have. The review shows them before rho saves anything.
- `rho doctor` and **Check setup** find missing keys, and MCP servers that are missing or need a login.
- If a key or MCP server stops a launch, the app lists what is missing and how to fix it. The project's page shows this too.

### Changed

- **Library** in the app shows a card for each use-case, with a page for each. To add files by dragging, choose **Add to library** first, then drop them there.

### Security

- Code in a new sandbox can't attach MCP servers itself. Before, it could attach any server that `sbx` had, and use its login. Existing sandboxes change only after `rho sandbox reset`.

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
