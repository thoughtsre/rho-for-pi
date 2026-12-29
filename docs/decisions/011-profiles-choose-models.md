# ADR-011: Profiles choose models, and sbx holds the API keys

**Status**: Proposed
**Status history**:
- 2026-12-29 — Proposed

**Implementation**: none yet

## Context

rho supports only model servers that need no API key. This excludes OpenAI's API, and also a user's own server that requires a key.

Two things stand in the way:

- **Keys:** rho must never store one, and Pi and its extensions can read anything in the sandbox.
- **Access:** every project shares `models.json`, and each launch allows every server in it. A hosted provider would reach all projects, including ones meant to stay local.

`sbx` can keep a key on the host. Its proxy adds the key to requests as they leave the sandbox.

### Test results

Tested on 29 December 2026 with `sbx` 0.57.0, Pi 1.12.0 and fake keys. OpenAI's error message showed which key it received.

| Check | Result |
| --- | --- |
| Built-in `openai` secret | Replaces any key that is sent, and adds one if there is none |
| The same through Pi, with a placeholder in `models.json` | Passed |
| Custom secret for another host | Replaces only its exact placeholder |
| The real key inside the sandbox | Not in the environment. The proxy also hid it in a response that repeated it. |
| Secret for one sandbox | Deleted with the sandbox |
| Global secret | Still works in a recreated sandbox, and **every sandbox can use it** |
| Blocking OpenAI for one sandbox | Passed, despite a global key. The block survived a restart, and can be added to a stopped sandbox. |
| Changing between blocked and allowed | Passed, but `sbx` refuses the new rule until the old one is removed |

A sandbox reached OpenAI without a rule from rho. The machine-wide `sbx` policy allows it, through a default rule named `default-ai-services`.

## Decision

A profile can list the models that its projects may use. The user stores each API key once in `sbx`, for all sandboxes. rho blocks a server that needs a key in every project that doesn't list it.

### Choosing models

- A profile has an optional `models` list, with names such as `openai/MODEL_ID`. Pi starts with the first one.
- `rho init` copies the list to the project, as it does for settings. An update replaces the project's list if the profile has one. A reset always replaces it.
- A project without a list gets every model that needs no key. A model that needs a key must always be listed.
- rho copies only the project's models into the sandbox. If none is left, rho stops and says so.
- `rho resume` keeps the session's model only if the project may still use it. Otherwise, rho says so and uses the project's first model.

### Keys

- The user stores the key with `sbx`. rho shows the command, and never sees the key.
- Services that `sbx` knows, such as OpenAI, use its built-in secrets. Other servers use custom secrets.
- `models.json` marks a provider that needs a key with a placeholder, such as `"apiKey": "sbx-openai"`. A custom secret uses the same placeholder.
- A launch doesn't check that a key is stored or valid. If it isn't, Pi shows the server's error.

### Blocking

- At each launch, rho allows the servers of the project's models. It blocks every other server that needs a key.
- A server needs a key if any provider with its address has the placeholder. Another provider with the same address can't avoid the block.
- rho removes the old rule before it adds the opposite one. If it can't add a block, it doesn't start Pi.
- A stored key reaches existing sandboxes at once. So `rho model add` blocks the server in all of rho's sandboxes before it asks the user to store the key.
- The wizard's sandbox gets only models that need no key, and blocks the other servers.

### Adding a model

`rho model add` first contacts the server without a key. If the server requires one, rho asks for the model's ID and context window, because it can't list the models.

`rho doctor` checks such a server only from the sandbox, where the proxy adds the key. This is how the user finds a missing or wrong key.

### Reviewing the wizard's changes

Pi can edit profiles and `models.json` in the wizard. The review shows these changes first, next to changed server addresses:

- A model that needs a key was added to a profile.
- A provider's placeholder was changed, or a provider that needs a key was removed.

## Rationale

### Why this approach

It needs no software besides `sbx`, and works wherever `sbx` does. The user enters a key once, and new worktrees and recreated sandboxes can use it.

The list belongs in the profile because it depends on the kind of work. It is copied to the project like the rest of the profile, so a later change to the profile doesn't affect a project until the user applies it.

`sbx` ties each key to its host. A changed URL in `models.json` therefore can't send the key to another server.

### Alternatives considered

- **Only leave the model out of the sandbox's `models.json`** — hides it in Pi, but any code in the sandbox could still use the key.
- **A key for each sandbox, read from the macOS Keychain** — gives no access by default, but needs different code for each platform.
- **A key typed in for each sandbox** — must be entered again for every worktree and after every reset.
- **The key in `models.json`** — puts the real key where Pi and its extensions can read it.
- **`/login` in the sandbox** — writes a real credential there, which Pi's documentation advises against.

## Consequences

- A sandbox that rho didn't create can use a stored key, if it can reach the server.
- Blocking works for a whole server. A project that lists one OpenAI model could call the others with its own code.
- Pi and its extensions can't read a key, but can spend money with it. The documentation should recommend a separate key with a budget.
- With a hosted provider, prompts and code leave the user's control. rho says so when the user adds one to a profile.
- rho can block only the servers in `models.json`. When the last model of a server with a key is removed, rho tells the user to delete the key from `sbx` too.
- Custom secrets are experimental in `sbx`, so they may change.
- Subscription logins, such as a ChatGPT plan, are not covered. `sbx` stores that login globally too, so the same blocking could work, but it hasn't been tested.
- Accepting this ADR changes two rules in [AGENTS.md](../../AGENTS.md): the only provider is a server that the user runs, and hosted providers are out of scope.
- It also changes [file formats](../specs/file-formats.md), [CLI commands](../specs/cli.md) and the [system overview](../architecture/system-overview.md).

## Open question

Settle this before accepting this ADR: does Pi get a full answer from OpenAI with a real key? The tests used only fake ones.
