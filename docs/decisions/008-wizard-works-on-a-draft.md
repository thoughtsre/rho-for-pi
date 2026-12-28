# ADR-008: Pi changes rho's settings on a draft

**Status**: Accepted
**Status history**:
- 2026-12-28 — Accepted.

**Implementation**: `rho wizard`

## Context

Users want to describe a change to their library, profiles or models in words, and have Pi make it. Until now, nothing from a sandbox ever reached rho's storage. Everything inside a sandbox is untrusted, so letting Pi write there needs a decision.

## Decision

`rho wizard` runs Pi in its own sandbox, on a copy of the user's settings called the draft. The user reviews the changes on the host, and only then does rho save them.

- **Mounted:** the draft, in `~/.cache/rho/wizard`, and nothing else.
- **Copied in:** rho's own code, `models.json`, and a prompt that explains rho.
- **Available to Pi:** a `rho` command that has only `resource`, `profile` and `model`, and works on the draft.
- **Left out:** the user's own extensions, skills and Pi settings, so they can't affect the wizard.

After Pi exits:

1. rho deletes the sandbox, so that nothing can change the draft any more. If that fails, rho doesn't read the draft.
2. rho reads the draft without following symlinks, with a limit on its size, and copies it to a private folder.
3. rho checks the copy as it would check the user's own files. It refuses a changed file that doesn't belong to a resource, a use-case or a profile.
4. rho lists the changes. New or changed server addresses come first, then anything that runs code.
5. The user saves or discards them. rho saves only the changed files, and nothing if the user changed the same things meanwhile.

## Rationale

### Why the existing options fall short

With the command options, the user must already know the name of every resource and setting. The checkboxes can't suggest what fits a kind of work.

### Why this approach

Safety comes from the sandbox and the review. The prompt only guides Pi, because Pi can still edit the draft directly. The checks therefore look at the files, and not at which commands Pi ran.

### Alternatives considered

- **Pi runs `rho` on the host** — is simpler, but gives Pi a shell with access to the user's files.
- **Mount `~/.config/rho`** — needs no copying, but changes would apply without a review. Pi could also change the library's Git repo, and the copies of every project.
- **Have Pi propose commands for the user to run** — is safe, but Pi couldn't see errors and correct them.

## Consequences

- The review is the last protection. A user who saves without reading can add a server that receives their code, or an extension that runs in later sandboxes.
- The library has Git history, so a saved change can be undone. `models.json` has none, so rho keeps the previous one as `models.json.bak`.
- The wizard needs a working model, so it can't set up the first one.
- Pi can read the whole library in the wizard. As in every rho sandbox, it can also reach whatever the machine-wide `sbx` policy allows.
- Pi can't reach a new model server from the sandbox, so `rho model add` saves it there without checking it.
- rho's own code also runs on the Node version in the Pi image. That is Node 24.24 now, which is older than `engines` in `package.json` requires on the host. Test the wizard in a real sandbox after changing the image or rho's use of Node.
