# Dashboard v2 brief (Josh, 2026-11-02 18:32)

What Josh said:
- Overview should be everything. Drop the separate "Everything" layout.
- Usage is the priority on the dashboard.
- Cost gets its own view (menu entry) and is left out of Overview.
- Too many text-heavy widgets. Make them visual.
- The numbers look off.
- "Projects" on the dashboard and on chat rows should be the content the person is working on, not Canopy's sidebar projects (those are machines: Main-PC, Stream-PC). Example: a chat started in Library Nook that edits agent-watch files is working on Canopy, not on "Library Nook".
- Custom dashboarding: "we need to be able to use different data sets we can set ourselves for custom time frames and based on custom things."

## Numbers that are off (found 18:33)

1. `activeMinutes` for 2026-11-02 is 2159 (36 hours). It sums parallel sessions. Active time must be wall-clock: the union of active intervals across sessions per day. Agent time (the sum) is a different metric with its own name.
2. Dashboard totals count chats from before Start fresh (historySince) while Productivity and chat lists hide them. Rule from now on: dashboard numbers count all history unless a data set filters it; chat lists keep hiding pre-cutoff chats.
3. Tokens exclude cache reads; cost includes them. A chat shows "$6.33, 242K tokens". Every token number must say which tokens it counts, and the data must carry input, output, cache write and cache read separately.
4. Tools widget shows an unlabeled % column (it is the error rate).
5. GPT/Codex models show cost 0 with no explanation (subscription). Say so.

## Data contract (server foreman builds it, web foreman codes against it)

`GET /api/usage/facts?from=YYYY-MM-DD&to=YYYY-MM-DD` (both optional, inclusive, local days). Response:

```json
{
  "generatedAt": 0,
  "historySince": "ISO or null",
  "rows": [
    { "day": "2026-11-02", "hour": 14, "session": "id", "engine": "claude", "host": "MAIN-PC",
      "model": "claude-opus-5-5", "folder": "C:/Users/joshb/Documents/Library Nook", "project": "Canopy",
      "input": 0, "output": 0, "cacheWrite": 0, "cacheRead": 0, "cost": 0, "msgs": 0 }
  ],
  "sessions": { "id": { "title": "string or null", "project": "Canopy", "folder": "...", "engine": "claude",
      "host": "MAIN-PC", "started": "ISO", "last": "ISO", "agentMinutes": 0, "old": false } },
  "activeMinutes": { "2026-11-02": 0 },
  "tools": [ { "day": "2026-11-02", "session": "id", "tool": "Bash", "calls": 0, "errors": 0 } ],
  "agents": [ { "day": "2026-11-02", "session": "id", "agent": "foreman-builder", "ok": 0, "failed": 0 } ]
}
```

- `rows` are one per day x local hour x session x model. Client filters and sums them.
- `project` is the content project: the git repo (worktrees under agent-watch-lanes resolve to their main repo) or vault area that most of the session's file reads and edits touched; fall back to the session's working folder. Display name: alias from canopy.json `contentNames` (seed `{"agent-watch": "Canopy"}`), else the repo folder name.
- `old` is true when the session started before `historySince`.
- Keep the existing `/api/usage` working until the web side moves off it.

## Data sets (web)

A data set is a saved, named filter: time frame (preset relative range or a custom from/to date range) plus any of project, engine, model, machine, agent type, folder, and "since Start fresh". Every widget can be pointed at a data set (default: the dashboard's own range). The custom chart builder picks a data set, a metric (tokens by kind, cost, active time, agent time, chats, messages, tool calls, tool errors, agent runs, agent failures), a breakdown (day, hour, project, model, engine, machine, agent, tool) and a chart type (bars, line, stacked bars, donut, single number). Data sets and custom charts save with the dashboard layout in localStorage.
