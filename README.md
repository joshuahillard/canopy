# Canopy

Canopy shows every live agent session and subagent on your machines in one page. Agent hooks send each event to a small Node server on your computer. The server keeps the live state and pushes changes to the page within a few seconds. You can see what each session was asked, which tool it is running, which subagents it started and why, and what it last said. You can also start and steer chats from the page.

Each person runs their own Canopy on their own machine. It works with one machine and needs no ssh.

## Prerequisites

- Node.js 24 or newer
- Python 3
- At least one agent CLI: Claude Code, Codex, Cursor or Grok
- `gh` (GitHub CLI), optional, for GitHub features and desktop app updates

## Install on Windows

From the repo folder:

```
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install.ps1
```

The script checks node, npm and python, builds the web app, registers the server and tailer to start at sign-in, installs the agent hooks pointed at `http://localhost:8790`, and prints the address. Your hook settings file is backed up first. Re-running is safe. New agent sessions pick up the hooks; sessions that were already open do not.

## Install on Mac

From the repo folder:

```
bash deploy/install.sh
```

The script checks node (24 or newer), npm and python3, installs packages, builds the web app, installs the hooks, and writes two login items to `~/Library/LaunchAgents`: `com.canopy.server` and `com.canopy.tailer`. They start at login and restart if they stop. Logs go to `~/Library/Logs/Canopy/`. Re-running is safe. On Linux the script installs the hooks and prints the commands to start the server and tailer.

## First run

Open http://localhost:8790. The first time, Canopy shows a setup screen. It detects your computer name, your user name, which agent CLIs are installed, and whether the hooks are in place. If a CLI is installed but not signed in, the screen offers to sign it in. Confirm your name and machine and finish. Open the setup screen again with http://localhost:8790/?setup=1.

## Settings > Connections

Connections lists connectors in two groups, Models and GitHub. Choose Sign in on a connector and Canopy runs that CLI's own login. Tokens stay in your operating system keychain; Canopy does not write them to its own files. To add more connectors, put them in a folder and set `connectorsDir` in `canopy.json` to that folder.

## Data folder

| System | Folder |
|---|---|
| Windows | `%LOCALAPPDATA%\CanopyData` (existing installs keep `%LOCALAPPDATA%\AgentWatch`) |
| Mac | `~/Library/Application Support/CanopyData` |
| Linux | `~/.local/share/CanopyData` |

It holds `canopy.json`, the `events` folder (one JSONL file per UTC day), and chat session logs. On start, the server replays yesterday's and today's events to rebuild state. `PORT` changes the port from 8790.

## Config file

Canopy keeps its own settings in `canopy.json`, in the data folder. Set `CANOPY_CONFIG` to use another path. The setup screen writes this file; you can also edit it by hand and restart the server.

```json
{
  "version": 1,
  "user": "Sam",
  "setupDone": true,
  "machines": [
    { "name": "DESKTOP-1", "label": "Desktop", "local": true },
    { "name": "LAPTOP-2", "label": "Laptop", "local": false, "ip": "192.168.1.20", "ssh": "sam@laptop-2" }
  ],
  "connectorsDir": null,
  "correctionsQueue": null
}
```

- `name` is the machine's computer name in capitals. Hooks send it in the `X-Agent-Host` header, and Canopy groups events by it.
- Exactly one machine has `"local": true`: the machine the server runs on. Canopy always sets its `name` to this computer's name; `label` is yours to choose.
- `ip` lets that machine reach the server. Canopy accepts requests only from this machine and from the `ip` of each configured machine. It also uses `ip` to name events that arrive without an `X-Agent-Host` header.
- `ssh` is optional. When set, Canopy probes that machine's agent CLIs over ssh. It must be `user@host` or `host`, using letters, digits, dot, dash and underscore.
- If the file exists but cannot be read, Canopy runs with defaults and refuses to save over it until you fix or remove it.
- `connectorsDir` is an optional folder with extra connectors for Settings > Connections.
- `correctionsQueue` is an optional path to a corrections queue markdown file. When it is null, the dashboard leaves out the "rules changed today" line.

Without a config file, Canopy names only this machine and shows the setup screen.

The API behind the setup screen is `GET` and `PUT /api/setup` and `GET /api/setup/detect`.

## Add a second machine

The server runs on one machine. Other machines send their events to it.

1. On the server machine, run `deploy\install-server.ps1` once from an elevated PowerShell so it can add the firewall rule "Canopy 8790" (TCP 8790, local subnet only, Private network profile).
2. On the other machine, install the hooks pointed at the server: `python -I tools/install_hooks.py --url http://<SERVER-NAME>:8790`.
3. Optional: on the other machine, install the transcript tailer so Canopy shows assistant text: `powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install-tailer.ps1 -Server http://<SERVER-NAME>:8790`.
4. Add the machine to the list in setup (or in `canopy.json`) with its computer name, its `ip`, and its `ssh` target if you want its CLIs probed.
5. On the server machine, pair the other machine so its hooks and tailer send the hook token: `powershell -NoProfile -ExecutionPolicy Bypass -File deploy\pair-remote.ps1 -Target <user>@<other-machine>`. It copies the `hook-header` file over ssh. Without it the server answers every event from that machine with 401.

The server accepts requests from this machine and from the `ip` of each configured machine. Requests from any other address get 403. Requests from another machine also need a token; see LAN token in `deploy/README.md`.

## Health

The Health page (Sidebar, the command palette, or `?view=health`) shows, for each machine, when Canopy last heard from it, the last event name, and the event count for the last 24 hours. It also shows whether the hooks are installed here, and any host that sent events but is not in the config. The data comes from `GET /api/health`.

## Hook options

`tools/install_hooks.py` takes:

- `--settings <path>` writes to another settings file.
- `--url <url>` sets the server address. The default is `http://localhost:8790`.
- `--remove` takes the Canopy hooks out again, whichever server they point at.

A new `--url` replaces the Canopy hooks already there. The default settings file is `settings.json` in `CLAUDE_CONFIG_DIR` when it is set, else in `~/.claude`.

## Run it by hand

Install the root packages with `npm ci` at the repo root (the terminal panel needs `@lydell/node-pty`). Build the web app once with `cd web && npm ci && npm run build`, then run `npm start` at the repo root and open http://localhost:8790. Open http://localhost:8790/?mock=1 to see the demo with fixture events.

| Variable | Default | What it points at |
|---|---|---|
| `CANOPY_DATA` | `<data folder>/events` | Event JSONL files |
| `CANOPY_SESSIONS` | `<data folder>/sessions` | Chat session logs |
| `CANOPY_CONFIG` | `<data folder>/canopy.json` | Canopy settings |
| `CLAUDE_CONFIG_DIR` | `~/.claude` | Claude transcripts (`projects/`), `settings.json` hooks and `.claude.json` |
| `CODEX_HOME` | `~/.codex` | Codex sessions (`sessions/`) |
| `CANOPY_USAGE_CACHE` | `<data folder>/usage-cache.json` | Usage totals cache |

The old `AGENT_WATCH_*` names are still read, for old installs.

To try it with scratch data and leave your real Claude and Codex files alone, point all of them at a temp folder before `npm start`:

```
$t = "$env:TEMP\canopy-try"
$env:CANOPY_DATA = "$t\events"; $env:CANOPY_SESSIONS = "$t\sessions"
$env:CANOPY_CONFIG = "$t\canopy.json"; $env:CLAUDE_CONFIG_DIR = "$t\claude"; $env:CODEX_HOME = "$t\codex"
$env:CANOPY_USAGE_CACHE = "$t\usage-cache.json"
npm start
```

## Run the tests

```
npm test
python -I -m unittest discover -s tools -p "test_*.py"
python -I -m unittest discover -s tailer -p "test_*.py"
cd web && npm run build
```

The tests use temp folders and never touch the real event data or `~/.claude`.

## Deploy scripts

The `deploy/` folder holds the install scripts. The `.ps1` files are for Windows and run with `powershell -NoProfile -ExecutionPolicy Bypass -File`. The `.sh` files are for Mac and Linux. See `deploy/README.md`.

- `install`: the one-command install.
- `install-server`: the server scheduled task and the firewall rule (Windows).
- `install-tailer`: the transcript tailer task (Windows). `-Server` sets the server address.
- `uninstall`: removes the tasks or login items, and the hooks.
- `status`: shows whether the server and tailer are running (Windows).

## What it cannot show

Claude's private reasoning is empty in transcripts and hook streams. Canopy cannot show why a session chose a step. The decision trail is made of what it can see: the user asks, tool calls, subagent dispatch prompts, and the `Reason:` line at the start of a dispatch prompt when the agent writes one.

## Uninstall

- Windows: `powershell -NoProfile -ExecutionPolicy Bypass -File deploy\uninstall.ps1` removes the tasks, the firewall rule and the hooks.
- Mac and Linux: `bash deploy/uninstall.sh` removes the login items and the hooks.

Both leave the data folder in place. Delete it by hand to remove your history.

## Desktop app

Canopy has a desktop app: a window over the live Canopy server. The UI updates live from the server, and the shell updates itself.

### Install on Windows

Run `Canopy_x.y.z_x64-setup.exe` from the release. The app uses the server task from `deploy\install.ps1`. To use a server on another machine, set `%APPDATA%\com.joshuahillard.canopy\server.json` to `{"url":"http://<SERVER-NAME>:8790","token":"<access token>"}`. Get the token on the server machine: `node server/auth.mjs link` prints the access link, and the token is the part after `?token=`. Without it the app shows the page "Canopy needs its access link". The server speaks plain HTTP, so the token crosses your LAN unencrypted.

### Install on Mac

The Mac app runs standalone. It refuses non-loopback addresses and uses a server bound to 127.0.0.1 with `CANOPY_STANDALONE=1`.

1. Run `bash deploy/install.sh` so the login items exist. The app then restarts the server through launchd when it is down. Without them it starts `node` itself.
2. Install the `.dmg` from the release.
3. On macOS 15 and later, open the app once. Then go to System Settings > Privacy & Security and choose Open Anyway. Or run `xattr -dr com.apple.quarantine /Applications/Canopy.app`.

Node is a prerequisite and is not bundled. Bundling it as a Tauri sidecar (`externalBin`) needs one node binary per target triple, a universal build, and about 40 MB more per release, and it would hide Node upgrades from the user. That is not worth it yet.

### Updates

The app checks on start and every 4 hours through `<server>/api/shell-update`. The server reads the release with the server machine's `gh auth login` or `GH_TOKEN`. A prompt asks Restart to update. Signatures are checked with the bundled public key. Without `gh` the app still runs.

### Releasing

Open a `release: vX.Y.Z` pull request that bumps the version in `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml` and adds `release-notes/<version>.md`. After it merges, tag `vX.Y.Z` from `main` and push the tag. The desktop workflow verifies the version, builds both platforms, publishes the release and mirrors it to `canopy-releases` (needs the `RELEASES_TOKEN` secret). Tags are never moved; a bad release gets a patch version.

### Building locally

```
npm install
npm --prefix web ci
npm run tauri build
```
