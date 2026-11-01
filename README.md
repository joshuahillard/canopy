# Canopy

The app is Canopy. Scheduled task names, the folder and the repo still say Agent Watch.

Canopy shows every live Claude Code session and subagent running on MAIN-PC and STREAM-PC. It runs on one page. Each Claude hook event on either PC is sent to a small server on MAIN-PC, which keeps the live state and pushes changes to the browser within a few seconds. You can see what each session was asked, what tool it is running now, which subagents it started and why, and what it last said. Slice 1 covers Claude Code only. Codex, Cursor and Grok are out of scope for now.

## Architecture

- Claude Code HTTP hooks on both PCs POST each event to `POST /hooks/:event`.
- The Node server on MAIN-PC, port 8790, appends each event to a daily JSONL file and reduces it to live state.
- The server streams the state to the browser over SSE at `/api/stream`.
- `shared/reduce.mjs` is the pure reducer used by both the server and the web app.
- The web app in `web/` has three views: Board, Timeline and Flow.

## Run it locally

1. Install dependencies if the repo needs them, then run `npm start`.
2. Open http://localhost:8790.
3. Open http://localhost:8790?mock=1 to see the demo with fixture events.

Event files go to `%LOCALAPPDATA%\AgentWatch\events\`. Set `AGENT_WATCH_DATA` to use another folder. On start, the server replays today's file to rebuild state.

## Install the hooks on a PC

Run this on each PC you want to watch:

```
python -I tools/install_hooks.py
```

The script merges the hook entries into `~/.claude/settings.json`. It backs the file up first to `~/Backups-local/agent-watch-<YYYYMMDD-HHMMSS>/settings.json`. It leaves every existing hook alone, and a second run changes nothing.

Options:

- `--settings <path>` writes to another settings file.
- `--url <url>` sets the server address. The default is `http://MAIN-PC:8790`.
- `--remove` takes the Canopy hooks out again.

## Run the tests

```
node --test "shared/**/*.test.mjs" "server/**/*.test.mjs"
python -I -m unittest discover -s tools -p "test_*.py"
python -I -m unittest discover -s tailer -p "test_*.py"
npm run build
```

The last command runs in `web/`. The tests use temp folders and never touch the real event data.

## Deploy scripts

The `deploy/` folder holds the scripts for MAIN-PC and STREAM-PC. Each script runs with `powershell -NoProfile -ExecutionPolicy Bypass -File`.

- `install-server`: installs the server as a scheduled task on MAIN-PC.
- `install-tailer`: installs the transcript tailer.
- `uninstall`: removes the installed tasks.
- `status`: shows whether the server and tailer are running.

## What it cannot show

Claude's private reasoning is empty in transcripts and hook streams as of 2026-11-01. Canopy cannot show why a session chose a step. The decision trail is made of what it can see: the user asks, tool calls, subagent dispatch prompts, and the `Reason:` line at the start of a dispatch prompt when the agent writes one.
