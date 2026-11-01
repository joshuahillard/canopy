# Agent Watch, slice 1 spec (2026-11-01)

Ticket: Library Nook, Operations/Pipeline/Agent Watch.md. Outcome: one page on MAIN-PC shows every live Claude Code session and subagent on MAIN-PC and STREAM-PC within three seconds of a change.

## Architecture

Claude Code HTTP hooks on both PCs POST each hook event to a small Node server on MAIN-PC. The server appends events to JSONL, reduces them to live state, and streams them to the browser over SSE. The browser renders three views: Board, Timeline, Flow.

- Node 24, no runtime dependencies in `server/` (node:http, node:fs only). ESM, `.mjs`.
- `web/` is React 19 + Tailwind 4 + motion + lucide-react, built with esbuild, same tooling as `~/Documents/Personal/LibraryNookUI` (copy its build.mjs and tsconfig approach). Output `web/dist/`, served by the server at `/`.
- `shared/reduce.mjs` holds the pure reducer used by server and web. `shared/types.d.ts` holds the types.
- Port 8790 on MAIN-PC, bound to 0.0.0.0. Accept requests only from 127.0.0.1, ::1 and 10.0.0.0/24; reject others with 403.
- Event files: `%LOCALAPPDATA%\AgentWatch\events\YYYY-MM-DD.jsonl` (override with env `AGENT_WATCH_DATA`). On start, replay today's file to rebuild state.
- Tests run with `node --test`. Nothing in tests touches the real data folder; use a temp dir.

## Hook registration (both PCs)

`tools/install_hooks.py` merges these into a Claude `settings.json` (default `~/.claude/settings.json`; `--settings <path>` for another; `--url` default `http://MAIN-PC:8790`; `--remove` takes them out). It backs the file up first to `~/Backups-local/agent-watch-<YYYYMMDD-HHMMSS>/settings.json` (a `-2`, `-3` suffix is added if that folder exists), is idempotent (a second run changes nothing), and leaves every other hook untouched, including other hooks in the same group and group fields such as `matcher`. Run with `python -I`.

Events: SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, SubagentStart, SubagentStop, Stop, SessionEnd. Each entry is an async command hook:

```json
{ "hooks": [ { "type": "command", "async": true, "timeout": 5,
  "command": "curl.exe -s -m 2 -o /dev/null -X POST -H \"Content-Type: application/json\" -H \"X-Agent-Host: $COMPUTERNAME\" --data-binary @- http://MAIN-PC:8790/hooks/<EventName>" } ] }
```

Why a command and not an HTTP hook: Claude Code refuses HTTP hooks to private LAN addresses ("HTTP hook blocked: main-pc resolves to 10.0.0.248 (private/link-local address). Loopback (127.0.0.1, ::1) is allowed"). Command hooks run through Git Bash on both PCs, Windows ships `curl.exe`, and Claude pipes the hook JSON to stdin, which `--data-binary @-` posts. Our child is identified by a command containing `<url>/hooks/<Event>`; an old `type: http` child with that url is also ours and is replaced by the command form on the next run. Install and remove touch only our child, never its siblings.

No `matcher` (fire on everything). `async` means a down server never blocks a tool call; `-m 2` and `timeout 5` cap the worst case.

## Server HTTP API

- `POST /hooks/:event` body is the Claude hook JSON. Server adds `ts` (ISO receive time), `host` (header `X-Agent-Host`, else from the remote IP: 10.0.0.248 MAIN-PC, 10.0.0.48 STREAM-PC, else the IP), `event` (`:event`). Truncate `tool_input` to 4 KB and `tool_response` to 2 KB of JSON text before storing. Respond `200` with empty body within 50 ms; never wait on disk before responding.
- `GET /api/state` returns the reduced state JSON.
- `GET /api/stream` is SSE: first message `state` with full state, then one `event` message per raw event, plus a `ping` every 15 s.
- `GET /api/events?since=<ISO>&limit=<n>` returns raw events (default limit 500).
- `GET /` and static files from `web/dist`.
- `GET /healthz` returns `{ok:true, sessions:<n>, uptime:<s>}`.

## Reducer (shared/reduce.mjs)

`reduce(state, event) -> state` (pure, returns a new object). `emptyState()`.

State:
```
{ sessions: { [key]: Session }, updated: ISO }
key = host + ":" + session_id
Session = { key, host, session_id, cwd, project (last path segment of cwd), model (from SessionStart if present, else null),
  permission_mode, started, last_seen, status: "working" | "idle" | "ended" | "stale",
  ask (latest UserPromptSubmit prompt, first 300 chars), ask_at,
  current_tool: null | { name, summary, tool_use_id, since },
  tool_count, last_message (last_assistant_message from Stop, first 500 chars),
  subagents: { [agent_id]: Subagent }, trail: Trail[] (last 200) }
Subagent = { agent_id, agent_type, parent: key, prompt (Agent tool_input.prompt, first 500 chars), description (tool_input.description),
  reason (see below), started, ended, status: "working" | "done", current_tool, tool_count, last_message, trail: Trail[] (last 200) }
Trail = { ts, kind: "ask" | "tool" | "tool_done" | "dispatch" | "message" | "start" | "end", text, tool_name?, tool_use_id?, agent_id? }
```

Rules:
- Events with `agent_id` belong to `sessions[key].subagents[agent_id]`; create the subagent on first sight if SubagentStart was missed.
- UserPromptSubmit: status working, set ask, trail "ask".
- PreToolUse: current_tool set, tool_count+1, trail "tool". summary = for Bash `tool_input.command` first 120 chars; for Read/Edit/Write/Glob/Grep the file_path or pattern; for Agent `tool_input.description`; else tool name. When tool_name is Agent: trail "dispatch" with the prompt, and parse `reason`: the first line of the prompt if it starts with `Reason:` (case-insensitive), else null. Keep a `pending_dispatches` list on the session so the next SubagentStart with a matching agent_type picks up prompt, description and reason.
- PostToolUse: current_tool cleared, trail "tool_done" (text = first 160 chars of tool_response as text).
- SubagentStart: create subagent, status working, trail "start" on both the session and the subagent.
- SubagentStop: subagent status done, ended, last_message, trail "end".
- Stop: session status idle, last_message, current_tool cleared, trail "message".
- SessionStart: create or refresh session, status idle, started, trail "start". `source` kept.
- SessionEnd: status ended, trail "end" with reason.
- Any event updates last_seen. `markStale(state, now)` flips working sessions with no event for 30 min to stale; the server runs it every 60 s.

## Web (web/)

Three views, switchable with a top bar, state kept live through `/api/stream` (reconnect with backoff; show a "disconnected" chip).

1. Board: one column per host (MAIN-PC left, STREAM-PC right). Session cards: project, model, status chip, ask, current tool with elapsed, tool_count, last message, started. Subagent cards nested under their parent: agent_type, description, reason (shown as "Why:"), current tool, elapsed. Ended sessions collapse into a footer list for the host. Cards animate in and out with motion.
2. Timeline: pick a session; vertical trail of asks, tools, dispatches (with the subagent's own trail indented under it), messages, with timestamps and durations.
3. Flow: live node graph for the selected session: session node, subagent nodes, tool nodes for the current tool of each, edges labelled with the reason. Render with SVG and motion; no graph library.

Style: Nook dark. Background `#0f0f12`, panel `#17171a`, hover `#202024`, faint text `#6e6e76`, accent `#5b8def`, accent text `#8fb0f5`. Inter for body, JetBrains Mono for tool text (system fallback if not installed). Glass panels like LibraryNookUI. Use the `impeccable` skill for the design pass. Builder B works from this spec and `shared/types.d.ts`; mock events with the fixtures in `shared/fixtures/` (Builder A writes them).

## Tests

- `shared/reduce.test.mjs`: fixtures through the reducer produce the expected state; subagent events before SubagentStart; reason parsing; stale marking; truncation.
- `server/server.test.mjs`: start on a random port with `AGENT_WATCH_DATA` in a temp dir, POST a sequence of hook events, read `/api/state`, read one SSE message, check the JSONL file, check the 403 for a foreign IP (simulate through an injected address check).
- `tools/install_hooks.test.py` (unittest, run with `python -I -m unittest`): merge into an empty file, into a file with existing hooks, idempotent second run, `--remove`, backup written.
- `web`: `npm run typecheck` and `npm run build` pass.

## Out of scope for slice 1

Codex, Cursor and Grok sessions; the Pipeline board; chat hosting; assistant text before each tool call (needs a transcript tailer, slice 2).
