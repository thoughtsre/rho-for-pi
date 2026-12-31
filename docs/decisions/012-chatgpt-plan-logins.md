# ADR-012: A project can use a ChatGPT plan through a login that sbx holds

**Status**: Proposed. It waits for the [open question](#open-question) about expiry.
**Status history**:
- 2026-12-31 — Proposed

**Implementation**: none. Nothing is built until the open question is settled.

## Context

rho supports OpenAI's API with an API key ([ADR-011](011-profiles-choose-models.md)), but not a ChatGPT plan. `sbx` can hold a ChatGPT login on the host, and a test on 29 December 2026 showed that Pi works with it. [Issue #1](https://github.com/thoughtsre/rho-for-pi/issues/1) has that test.

The two use different servers and clients:

| | OpenAI's API | ChatGPT plan |
| --- | --- | --- |
| Provider in `models.json` | `openai-api` | `chatgpt` |
| `baseUrl` | `https://api.openai.com/v1` | `https://chatgpt.com/backend-api` |
| `api` | `openai-responses` | `openai-codex-responses` |
| Stored with | `sbx secret set openai` | `sbx secret set openai --oauth` |

The login gives access to the whole ChatGPT account, including chats and settings. Everything in a sandbox is untrusted, so this access needs a limit.

### Test results

Tested on 31 December 2026 with `sbx` 0.57.0 and Pi 1.12.0.

**Kit and approval:**

| Check | Result |
| --- | --- |
| Sandbox without the kit | `sbx` doesn't add the login |
| Approving the kit once in a terminal | `sbx` saves it for the service and its domains. Later sandboxes get the login without a terminal, also from a kit in another folder. |
| Deleting the kit's folder, then restarting the sandbox | The login and the block still work |
| `sbx inspect --json` | Lists the kit by the path it was created from |
| `sbx secret ls --json` | Shows `(oauth configured)` for a login and `(stored)` for an API key |

**Limits on the login:**

| Check | Result |
| --- | --- |
| `deny` rules in the kit | Enforced. `sbx` marks them as not editable. |
| Denying every method but POST | Blocks reads, but POST requests such as `/conversation` still carry the login. Unusual methods such as `PROPFIND` get through. |
| Denying every path except `/backend-api/codex/responses` | Passed with a generated list of 1,093 patterns. Pi still works. |
| Encoded paths, `//`, `..`, capitals, and other spellings of the host | All blocked |
| Character classes and braces in a path | `sbx` accepts them, but they never match. Only literal text and `*` work. |
| `api.openai.com` in a sandbox with the kit | Gets the login too, although the approval doesn't name it. OpenAI refused the calls that were tried. |

**Refresh:**

| Check | Result |
| --- | --- |
| Refresh request from the sandbox, with the kit's placeholder | 401. The daemon logs no replacement, and a made-up token gets the same answer. |
| The same in Docker's own Codex sandbox | 401 |

## Decision

### Provider

- The provider is called `chatgpt`, because Pi has its own provider named `openai-codex`.
- It needs a login, so the rules of ADR-011 for keys apply. A profile must list its models, and rho blocks it everywhere else.
- `sbx` keeps an API key or a login for OpenAI, not both. rho says what will be replaced before it starts either prompt.
- An API key stays the recommended choice. rho warns about the login before the user signs in.

### Kit

- rho creates a sandbox with its login kit only if the project lists a ChatGPT model. The wizard's sandbox never gets it.
- The kit contains the block, so no sandbox has the login without it. It allows only Pi's one path, and there it blocks every common method but POST. `sbx` lets unusual methods through, and ChatGPT refused the one that was tried.
- rho generates the block's patterns, because `sbx` can't express "every path except this one".
- `rho key set chatgpt` runs the login, then gets the kit approved with a temporary sandbox. rho never writes `credentials.yaml`.
- An existing sandbox can't get the kit. The launch stops and names `rho sandbox reset`, which deletes the sandbox's sessions.

### Blocking

- If `models.json` has either OpenAI provider, rho blocks `api.openai.com` and `chatgpt.com` wherever the project doesn't list that one.
- A project that stops listing ChatGPT keeps the kit in its sandbox, and rho blocks `chatgpt.com` as a whole.
- The launch stops if the kit, the login or the block is missing.

## Rationale

`sbx` adds the login only where a kit asks for it. This is safer than a stored API key, which every sandbox can use until rho blocks it.

### Alternatives considered

- **Block only the methods that read** — leaves POST access to the rest of the account.
- **Allow only Pi's path in the kit** — has no effect, because the machine-wide rule `default-ai-services` allows all of `chatgpt.com`.
- **Add the block as sandbox rules at launch** — a failure could leave a sandbox with the login and no block.
- **`/login` in the sandbox** — writes the real login where Pi and its extensions can read it.

## Consequences

- Pi and its extensions can't read the login, but can use up the plan's limits.
- The block depends on how `sbx` matches paths. Test it again after an `sbx` update.
- The block's patterns cover path segments that start with a letter, a digit, `-`, `_` or `.`. ChatGPT could add others.
- A change to Pi's path needs a new kit, and so a reset of each sandbox that has the old one.
- Kits are experimental in `sbx`, so they may change.

## Open question

Does the login still work after its token expires? A sandbox can't force a refresh, so `sbx` has to refresh the login on the host by itself. A test sandbox is kept to check this around 10 January 2027. If users would have to sign in every few days, this ADR is rejected.
