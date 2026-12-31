# Launch test

This passed on 28 December 2026 with `sbx` 0.57.0 and Pi 1.12.0. The results are in [ADR-003](../decisions/003-sbx-as-the-sandbox.md). Run it again after a major `sbx` or Pi update.

This records how `sbx` was tested, not how rho works now. The test mounted Pi's `agent/` and `sessions/` folders, but rho mounts only the workspace. See [ADR-005](../decisions/005-mount-only-the-workspace.md).

The case where the model server listens on this Mac's `localhost` has not been tested.

## Before you start

- Install the [requirements](requirements.md#to-run-rho) and sign in with `sbx login`.
- Start the model server with a model loaded. Any OpenAI-compatible endpoint works.
- Create a throwaway repo at `~/code/demo-repo` with one skill in `.pi/skills/`.

## 1. Set the addresses

Pick the case that matches your server.

**The server is on another hostname, such as one from `tailscale serve`:**

```bash
HOST_URL="https://MODEL_HOST/v1"        # as seen from the Mac
SANDBOX_URL="$HOST_URL"                 # as seen from the sandbox
RULE="MODEL_HOST:443"                   # change the port if it isn't 443
```

**The server listens on this Mac's `localhost`:**

```bash
PORT=8000                               # your server's port
HOST_URL="http://localhost:$PORT/v1"
SANDBOX_URL="http://host.docker.internal:$PORT/v1"
RULE="localhost:$PORT"                  # not host.docker.internal
```

Check that the server answers, and note the exact model ID:

```bash
curl "$HOST_URL/models"
MODEL_ID="..."
```

## 2. Create the project folders

```bash
P="$HOME/.config/rho/projects/demo"
mkdir -p "$P/agent/skills" "$P/agent/extensions" "$P/sessions"

cat > "$P/agent/models.json" <<EOF
{
  "providers": {
    "local": {
      "baseUrl": "$SANDBOX_URL",
      "api": "openai-completions",
      "apiKey": "not-needed",
      "models": [{ "id": "$MODEL_ID", "contextWindow": 32768, "maxTokens": 8192 }]
    }
  }
}
EOF
```

Grant project trust, or Pi won't load the repo-level skill:

```bash
echo '{ "defaultProjectTrust": "always" }' > "$P/agent/settings.json"
```

Change `contextWindow` to the length the server really loads. Then put one test skill in `$P/agent/skills` and one test extension in `$P/agent/extensions`.

## 3. Create the sandbox

```bash
cd ~/code/demo-repo
sbx create --name rho-demo --skills=off \
  -e PI_CODING_AGENT_DIR="$P/agent" \
  -e PI_CODING_AGENT_SESSION_DIR="$P/sessions" \
  docker.io/sbx/pi:latest \
  "$PWD" "$P/agent" "$P/sessions"

sbx policy allow network --sandbox rho-demo "$RULE"
sbx exec rho-demo -- curl -s "$SANDBOX_URL/models"
```

If the last command fails, run `sbx policy log rho-demo` to see what was blocked.

## 4. Start Pi

```bash
sbx run --name rho-demo -- --model "local/$MODEL_ID"
```

## 5. Delete the sandbox and resume

```bash
sbx rm rho-demo
```

Repeat step 3 in full. Deleting a sandbox also deletes its network rules. Then resume:

```bash
sbx run --name rho-demo -- --model "local/$MODEL_ID" --continue
```

## It passes when

- [ ] The sandbox can list the models on the server.
- [ ] Pi opens in the terminal and answers using that model, with no hosted provider set up.
- [ ] The model can use Pi's tools, for example to read and edit a file.
- [ ] The user-level skill, the repo-level skill and the extension all load.
- [ ] The host's own `~/.pi/agent` is neither visible nor changed.
- [ ] The session file appears in `$P/sessions` on the host.
- [ ] The conversation resumes after the sandbox is deleted and recreated.
- [ ] An extension with npm dependencies installs and loads inside the sandbox.
- [ ] A blocked website is refused, and allowing it works for this sandbox only.

## Keys and MCP servers

This part uses rho itself. Take a key that you can revoke, or a fake one and a service that shows what it received. Make two projects, and let only the first one's profile list the key and the servers.

- [ ] A script in the first project gets an answer that needs the key. `echo $NAME` there shows only the placeholder.
- [ ] The same script in the second project has no variable, and reaches the service without the key.
- [ ] Pi in the first project can call a tool of the remote server. In the second, `pi mcp list` doesn't show it.
- [ ] A local MCP server runs in the sandbox, and `pgrep` finds none on the Mac.
- [ ] After `rho init --reset` with a profile that lists neither, the next launch of the first project has no variable and no servers.
- [ ] The key is in no file of `~/.config/rho`, and nowhere in the sandbox.

### In the app

Start the app with `npm --prefix apps/desktop run tauri dev`. Add only servers and keys that you can remove afterwards.

- [ ] **Services** adds a key, a server with a login and one with a key in a header. Each waiting screen moves on by itself.
- [ ] A cancelled prompt adds no server and stores no key. **Services** then offers **Enter key…** for the key.
- [ ] A profile with the key and both servers can be applied, and Pi can use all three.
- [ ] A local server from a package with an exact version works after its key is added to the profile.
- [ ] After a server that a project lists is removed, a launch shows what is missing. It works again once the server is back.
- [ ] While `sbx` has a server, a sandbox from rho 0.1.2 can only be reset. The next launch then works.
- [ ] No screen of the app shows the key.

## If something fails

- **The sandbox can't reach a Tailscale hostname:** if the server runs on this Mac, use the `localhost` case. Otherwise try forwarding a `localhost` port on the Mac to the server.
- **The environment variables or mounts have no effect:** try Docker's [pi-sessions kit](https://hub.docker.com/r/sbx/pi-sessions) or a small custom kit.
- **`sbx` itself is unsuitable:** Pi documents [plain Docker](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/containerization.md), which gives weaker isolation.

## Record the result

If a later run fails or changes the design, write a new ADR in `docs/decisions/`. Include the `sbx` and Pi versions and the criteria that failed.
