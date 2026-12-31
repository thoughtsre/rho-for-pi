<img src="apps/desktop/src-tauri/icons/icon.svg" width="96" height="96" alt="The rho icon">

# rho

rho runs the [Pi coding agent](https://www.npmjs.com/package/@earendil-works/pi-coding-agent) in a Docker sandbox, with skills, extensions and settings for each project.

- **One folder:** the sandbox can see the folder you work in, and no other folder on your Mac.
- **Resources for each project:** keep your skills, extensions, prompts and packages in one library. Group them into profiles, and apply a profile to a project.
- **Your own model:** Pi uses an OpenAI-compatible server that you run, or OpenAI's API. If a provider needs an API key, `sbx` keeps it, and rho never sees it.

rho only starts the session. After that, you work in Pi's normal terminal interface.

There is a macOS app and a command line. Use either, or both together: they share the same projects, library and models.

## Requirements

- A Mac with Apple silicon
- [Docker Sandboxes (`sbx`)](https://docs.docker.com/sandboxes-cli/install/), signed in with `sbx login`. You don't need Docker Desktop.
- Node.js 26.15 or later, for the command line. The app has its own.
- Git
- An OpenAI-compatible model server, or an OpenAI API key

## Install

**The app:**

```bash
curl -fsSL https://raw.githubusercontent.com/thoughtsre/rho-for-pi/main/install.sh | sh -s -- --app
```

It opens Pi in iTerm if you have it, and otherwise in Terminal. You can also [download it in a browser](docs/setup/releasing.md#install-the-app-from-a-browser), but macOS may block it the first time.

**The command line:**

```bash
curl -fsSL https://raw.githubusercontent.com/thoughtsre/rho-for-pi/main/install.sh | sh
```

To update either one, run its command again. See [install and release](docs/setup/releasing.md) for other versions and how to uninstall.

### Build the app yourself

First [install Rust and the Xcode tools](docs/setup/requirements.md#to-develop-the-desktop-app). Then run this in a clone of the repo:

```bash
nvm install
npm ci
npm ci --prefix apps/desktop
scripts/build-app.sh --dmg
open apps/desktop/src-tauri/target/release/bundle/dmg/rho_*.dmg
```

Drag rho to Applications. If you have rho already, quit it first. This app is signed only for the Mac that built it.

## Use the app

Open rho from Applications. The first time, it helps you through three steps:

1. **Check this Mac.** rho says what to fix if `sbx` or Git isn't ready.
2. **Connect a model provider.** Enter its server's address, then pick the models that Pi can use.
3. **Choose your first folder.** It can be a Git repo or a plain folder.

Then choose **Launch in iTerm** or **Launch in Terminal** on the project's page. The first time, macOS may ask whether rho can control iTerm. Allow it, or Pi can't open there directly.

To continue an earlier session, choose **Resume** next to it. If the sandbox is stopped, choose **Start and show sessions** first.

| In the sidebar | What it's for |
| --- | --- |
| **Projects** | Launch Pi, resume sessions, apply a profile, or delete a project |
| **Ask Pi** | Tell Pi what to change in your library, profiles or models. You check the changes before rho saves them. |
| **Library** | See your skills, extensions and other resources by use-case. To add some, choose **Add to library**, or drag them onto that screen from Finder. |
| **Profiles** | Pick the resources, models, services and Pi settings for a kind of work |
| **Models** | Add providers, and see the models that Pi can use |
| **Services** | Add MCP servers and API keys for services such as Linear or GitHub, and choose which profiles can use them |
| **Sandboxes** | Reset, delete or clean up sandboxes |
| **Check setup** | Find out why Pi can't start or can't reach its model |

rho stays in the menu bar when you close its window. Click its icon to launch a project or see what is running. To end it, choose **Quit rho** there. Pi keeps running in its terminal.

## Use the command line

Connect to your model provider, then check that everything works:

```bash
rho model add
rho doctor
```

Make a folder a project, and start Pi in it:

```bash
cd my-project
rho init
rho launch
```

The folder can be a Git repo or a plain folder. To continue an earlier session, run `rho resume`.

### Start with only OpenAI

A project can use a model that needs an API key only if its profile lists it. These models can spend your money, and OpenAI gets your prompts and code. So create a profile first. It doesn't need any resources:

```bash
rho model add              # choose OpenAI's API, then enter the key
rho profile create plain   # choose the models
cd my-project
rho init --profile plain
rho launch
```

In the app, choose **Use OpenAI's API…** and enter the key. Then choose **Create a profile**, and pick that profile for your project.

### Add your own skills and extensions

rho comes without any resources or profiles. Add yours to the library, then pick from them in a profile:

```bash
rho resource add
rho profile create coding
rho init --profile coding
```

You can also describe what you want, and let Pi set it up:

```bash
rho wizard
```

Pi works on a draft in its own sandbox. You review the changes before rho saves them.

If the folder is a project already, `rho init` asks how to apply the profile. A project gets its own copies, so later changes to the library or the profile don't affect it until you run `rho init` there again.

### Give Pi other services

A profile can give its projects API keys and MCP servers. `sbx` keeps the keys and logins, and rho never sees them.

```bash
rho key add FIRECRAWL_API_KEY --host api.firecrawl.dev
rho mcp add notion --url https://mcp.notion.com/mcp
rho profile edit coding --keys FIRECRAWL_API_KEY --mcp-servers notion
```

Then run `rho init` in the project to apply the profile again. Anything in that project's sandbox can use the services, so list only what it needs.

In the app, open **Services** to add a key or a server. You enter keys and sign in through your terminal, because `sbx` asks for them there. Then apply the profile again on the project's page.

### Commands

Run `rho` on its own for a menu, or add `--help` to any command.

| Command | What it does |
| --- | --- |
| `rho init` | Make this folder a project, or apply a profile to it |
| `rho launch` | Run Pi in the project's sandbox |
| `rho resume`, `rho sessions` | Continue or list earlier sessions |
| `rho project` | List, show or remove projects |
| `rho sandbox` | List, reset, remove or prune sandboxes |
| `rho resource` | Manage the library |
| `rho profile` | Manage profiles |
| `rho model` | Manage the models that Pi can use |
| `rho key` | Manage API keys, for models and for other services |
| `rho mcp` | Manage remote MCP servers |
| `rho wizard` | Tell Pi what to change in the library, profiles or models |
| `rho doctor` | Check this Mac, `sbx` and the model servers |

The [command reference](docs/specs/cli.md) has the details.

## What the sandbox doesn't protect

- Pi can change anything in the folder you work in, including `.git`. Git hooks that it changes run on your Mac the next time you use Git there.
- The sandbox may reach more of the network than your model server, depending on your `sbx` policy.
- Sessions are stored in the sandbox, so deleting a sandbox deletes them.

The [system overview](docs/architecture/system-overview.md#trust-boundary) explains the trust boundary.

## Develop

```bash
git clone https://github.com/thoughtsre/rho-for-pi.git
cd rho-for-pi
nvm install
npm ci
npm ci --prefix apps/desktop
npm run check
```

`npm run check` also needs Rust. See [what to install](docs/setup/requirements.md#to-develop-the-desktop-app).

| Command | What it does |
| --- | --- |
| `node src/cli/main.ts` | Run the command line |
| `npm --prefix apps/desktop run tauri dev` | Run the app |
| `npm --prefix apps/desktop run dev` | Show the app in a browser with example data |

Start with [AGENTS.md](AGENTS.md), which links to the design docs and lists the project's rules.

## Get help

[Open an issue](https://github.com/thoughtsre/rho-for-pi/issues) for a bug or an idea. For a bug, add the output of `rho doctor`, but remove anything private from it first. I maintain rho in my spare time, so replies can take a while.

## License

[MIT](LICENSE). The app also contains other open source software. Its licenses are in `rho.app/Contents/Resources/rho`, in `THIRD-PARTY-LICENSES.txt` and the files next to it.

rho is an independent project. It isn't affiliated with or endorsed by the makers of Pi, Docker or OpenAI, and their names belong to their owners.
