# Canopy

The app is Canopy. Scheduled task names, the folder and the repo still say Agent Watch.

Canopy shows every live Claude Code session and subagent on your machines in one browser page. Claude Code hooks send each event to a small Node server on your machine. The server keeps the live state and pushes changes to the page within a few seconds. You can see what each session was asked, which tool it is running, which subagents it started and why, and what it last said. You can also start and steer Claude chats from the page.

Each person runs their own Canopy on their own machine.

## Install

You need Windows, Node.js 24 and Python 3.13 on PATH, and Claude Code. From the repo folder, run:

```
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install.ps1
```

The script:

1. Checks that node, npm and python are on PATH.
2. Installs the web packages and builds the web app in `web/`.
3. Registers and starts the "Agent Watch Server" scheduled task through `deploy\install-server.ps1`. The task starts at sign-in.
4. Adds the Canopy hooks to `~/.claude/settings.json` with `tools/install_hooks.py`, pointed at `http://localhost:8790`. The settings file is backed up first to `~/Backups-local/agent-watch-<YYYYMMDD-HHMMSS>/settings.json`.
5. Registers and starts the "Agent Watch Tailer" scheduled task through `deploy\install-tailer.ps1`, pointed at `http://localhost:8790`, so Canopy shows assistant text.
6. Prints the address: http://localhost:8790.

Re-running the script is safe. New Claude Code sessions pick up the hooks; sessions that were already open do not.

## First run

The first time you open Canopy, it shows a setup screen. It detects your computer name, your user name, which agent CLIs are installed (Claude, Codex, Cursor, Grok), whether the hooks are in place, and your Obsidian vaults. Confirm your name and machine and finish setup. You can open the setup screen again with http://localhost:8790/?setup=1.

## Config file

Canopy keeps its own settings in `canopy.json`, next to the event folder: `%LOCALAPPDATA%\AgentWatch\canopy.json`. Set `CANOPY_CONFIG` to use another path. The setup screen writes this file; you can also edit it by hand and restart the server.

```json
{
  "version": 1,
  "user": "Sam",
  "setupDone": true,
  "machines": [
    { "name": "DESKTOP-1", "label": "Desktop", "local": true },
    { "name": "LAPTOP-2", "label": "Laptop", "local": false, "ip": "192.168.1.20", "ssh": "sam@laptop-2" }
  ],
  "correctionsQueue": null
}
```

- `name` is the machine's Windows computer name in capitals. Hooks send it in the `X-Agent-Host` header, and Canopy groups events by it.
- Exactly one machine has `"local": true`: the machine the server runs on. Canopy always sets its `name` to this computer's name; `label` is yours to choose.
- `ip` lets that machine reach the server. Canopy accepts requests only from this machine and from the `ip` of each configured machine. It also uses `ip` to name events that arrive without an `X-Agent-Host` header.
- `ssh` is optional. When set, Canopy probes that machine's agent CLIs over ssh. It must be `user@host` or `host`, using letters, digits, dot, dash and underscore.
- If the file exists but cannot be read, Canopy runs with defaults and refuses to save over it until you fix or remove it.
- `correctionsQueue` is an optional path to a corrections queue markdown file. When it is null, the dashboard leaves out the "rules changed today" line.

Without a config file, Canopy names only this machine and shows the setup screen.

The API behind the setup screen is `GET` and `PUT /api/setup` and `GET /api/setup/detect`.

## Add a second machine

The server runs on one machine. Other machines send their events to it.

1. On the server machine, run `deploy\install-server.ps1` once from an elevated PowerShell so it can add the firewall rule "Agent Watch 8790" (TCP 8790, local subnet only, Private network profile).
2. On the other machine, install the hooks pointed at the server: `python -I tools/install_hooks.py --url http://<SERVER-NAME>:8790`.
3. Optional: on the other machine, install the transcript tailer so Canopy shows assistant text: `powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install-tailer.ps1 -Server http://<SERVER-NAME>:8790`.
4. Add the machine to the list in setup (or in `canopy.json`) with its computer name, its `ip`, and its `ssh` target if you want its CLIs probed.

The server accepts requests from this machine and from the `ip` of each configured machine. Requests from any other address get 403.

## Health

The Health page (Sidebar, the command palette, or `?view=health`) shows, for each machine, when Canopy last heard from it, the last event name, and the event count for the last 24 hours. It also shows whether the hooks are installed here, and any host that sent events but is not in the config. The data comes from `GET /api/health`.

## Hook options

`tools/install_hooks.py` takes:

- `--settings <path>` writes to another settings file.
- `--url <url>` sets the server address. The default is `http://localhost:8790`.
- `--remove` takes the Canopy hooks out again.

## Data

Event files go to `%LOCALAPPDATA%\AgentWatch\events\`, one JSONL file per UTC day. Set `AGENT_WATCH_DATA` to use another folder. On start, the server replays yesterday's and today's files to rebuild state. `PORT` changes the port from 8790.

## Run it by hand

The repo root has no npm dependencies, so there is no root install step. Build the web app once with `cd web && npm ci && npm run build`, then run `npm start` at the repo root and open http://localhost:8790. Open http://localhost:8790/?mock=1 to see the demo with fixture events.

| Variable | Default | What it points at |
|---|---|---|
| `AGENT_WATCH_DATA` | `%LOCALAPPDATA%\AgentWatch\events` | Event JSONL files |
| `AGENT_WATCH_SESSIONS` | `%LOCALAPPDATA%\AgentWatch\sessions` | Chat session logs |
| `CANOPY_CONFIG` | `%LOCALAPPDATA%\AgentWatch\canopy.json` | Canopy settings |
| `CLAUDE_CONFIG_DIR` | `~/.claude` | Claude transcripts (`projects/`), `settings.json` hooks and `.claude.json` |
| `CODEX_HOME` | `~/.codex` | Codex sessions (`sessions/`) |
| `AGENT_WATCH_USAGE_CACHE` | `%LOCALAPPDATA%\AgentWatch\usage-cache.json` | Usage totals cache |

To try it with scratch data and leave your real Claude and Codex files alone, point all of them at a temp folder before `npm start`:

```
$t = "$env:TEMP\canopy-try"
$env:AGENT_WATCH_DATA = "$t\events"; $env:AGENT_WATCH_SESSIONS = "$t\sessions"
$env:CANOPY_CONFIG = "$t\canopy.json"; $env:CLAUDE_CONFIG_DIR = "$t\claude"; $env:CODEX_HOME = "$t\codex"
$env:AGENT_WATCH_USAGE_CACHE = "$t\usage-cache.json"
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

The `deploy/` folder holds the Windows scripts. Each runs with `powershell -NoProfile -ExecutionPolicy Bypass -File`. See `deploy/README.md`.

- `install`: the one-command install above.
- `install-server`: the server scheduled task and the firewall rule.
- `install-tailer`: the transcript tailer task. `-Server` sets the server address.
- `uninstall`: removes the tasks and the firewall rule.
- `status`: shows whether the server and tailer are running.

## What it cannot show

Claude's private reasoning is empty in transcripts and hook streams as of 2026-11-01. Canopy cannot show why a session chose a step. The decision trail is made of what it can see: the user asks, tool calls, subagent dispatch prompts, and the `Reason:` line at the start of a dispatch prompt when the agent writes one.

## Desktop app

Canopy has a desktop app: a window over the live Canopy server. The UI still updates live from the server, and the shell updates itself.

### Install on Windows

On MAIN-PC, run `Canopy_x.y.z_x64-setup.exe` from the GitHub release. The app uses the Agent Watch Server task. On STREAM-PC, also set `%APPDATA%\com.joshuahillard.canopy\server.json` to `{"url":"http://MAIN-PC:8790"}`.

### Install on Mac

The Mac runs standalone only. The app refuses non-loopback addresses on macOS and runs its own server bound to 127.0.0.1 with `CANOPY_STANDALONE=1`. It reads only that Mac's `~/.claude` and never points at the home PCs.

1. Run `brew install node`.
2. Install the `.dmg` from the release.
3. On macOS 15 and later, open the app once. Then go to System Settings > Privacy & Security and choose Open Anyway. Or run `xattr -dr com.apple.quarantine /Applications/Canopy.app`.

### Updates

The app checks on start and every 4 hours through `<server>/api/shell-update`. The server reads the private release with the server machine's `gh auth login` or `GH_TOKEN`. A native prompt asks Restart to update. Signatures are checked with the bundled public key. The private key lives outside the repo at `C:\Users\joshb\Backups-local\canopy-updater\` and in the repo secrets.

On the Mac, updates need `gh auth login` or `GH_TOKEN` set to a read-only fine-grained token for `joshuahillard/agent-watch`. Without it the app still runs.

### Releasing

Bump the version in `src-tauri/tauri.conf.json`, then push the tag `vX.Y.Z`. The workflow takes about 10 minutes on Windows (2x billing) and about 18 minutes on macOS universal (10x billing). That is roughly 130 to 200 billed minutes per release.

### Building locally

```
npm install
npm --prefix web ci
npm run tauri build
```
