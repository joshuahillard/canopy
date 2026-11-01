# Agent Watch App: rebuild spec (2026-11-01 15:15)

Josh's verdict on Lanes: "I despise it. Dashboarding gone, visualization gone, reads like a garbled mess, terminal hacker look." He wants a clean product app: chat surface, dashboard, agent visibility, self-improvement, learning from what happens in real time. Clear visual cues, one theme throughout, easy to read. Inspiration: Linear, Notion, Vercel, Stripe dashboards, Apple-clean. Not a terminal.

## Visual system (tokens live in web/tailwind.css as CSS variables; every builder uses them)

- Ground `--bg` #0f1117; surface `--surface` #171a22; raised surface `--surface-2` #1e222c; border `--border` #272b36; text `--text` #e8eaf0; secondary `--text-2` #a0a6b5; muted `--text-3` #6b7280.
- Status colors, used everywhere the same way, with the same lucide icon: working `--working` #3b82f6 (icon Loader, spinning slowly); waiting `--waiting` #f59e0b (icon Hand); done `--done` #22c55e (icon Check); idle `--idle` #a0a6b5 (icon Pause); stale `--stale` #ef4444 (icon AlertTriangle); ended `--ended` #6b7280 (icon Circle). Machine colors: MAIN-PC `--main` #8b5cf6, STREAM-PC `--stream` #06b6d4.
- Radius 12px on panels and cards, 8px on inner elements, 999px on badges. Shadows soft: `0 1px 2px rgba(0,0,0,.3), 0 8px 24px rgba(0,0,0,.25)` on raised surfaces. Borders 1px `--border`.
- Type: Inter (self-hosted, already installed) everywhere. Sizes: 24px page title (600), 16px section (600), 14px body, 13px secondary, 12px labels. No monospace anywhere except inside a `<code>` for a command snippet in the chat, 13px, on `--surface-2`.
- Spacing on an 8px grid. Panels have 20px padding. Grid gaps 16px.
- Motion: 180 ms ease-out for enter and hover, a slow 1.2 s spin on the working icon only. Nothing else loops.
- Icons: lucide-react only, 16px in rows, 20px in tiles, same stroke everywhere.

## Layout (web/src/main.tsx)

Left nav rail 220px on `--surface`: wordmark "Agent Watch" with a lucide Activity icon, then nav items with icons: Overview, Agents, Chat, Timeline, Insights. Below them, a machines block: MAIN-PC and STREAM-PC with a colored dot, live counts (working, waiting). Bottom: connection pill (Live, green dot; Disconnected, red) and clock.
Main area: 32px padding, max width 1400px, page title plus one-line subtitle, then the page component. The selected session is global state (URL `?session=` and `?view=`). Ctrl+K opens the existing Palette.

## Pages

Overview (web/src/Overview.tsx): four metric tiles in a row (Working now, Waiting on you, Done today, Tool calls today), each with icon, number 28px, label, and a small 7-point sparkline of the last 7 x 10-minute buckets. Then two columns: left "Needs you" list (waiting sessions, each a row with status badge, project, waiting reason, time waiting, and a button "Open chat"); right "Activity" area chart (events per minute, last 60 minutes, two series by machine, from Charts.tsx). Below, "Agents" grid of AgentCard for every live session, grouped by machine with a machine header (colored dot, name, counts).

Agents (web/src/Agents.tsx): the full AgentCard grid with filters (All, Working, Waiting, Done) as segmented control, plus the Tree view (web/src/Tree.tsx) of the selected session on the right.

Chat (web/src/Chat.tsx): the selected session as a chat surface. Header: project, machine badge, model, status badge, started, elapsed. Messages: Josh's asks right-aligned on `--surface-2`; the agent's text left-aligned on `--surface`; tool calls as compact rows between messages with the tool icon (Terminal for Bash, FileText for Read, Pencil for Edit and Write, Search for Grep and Glob, Users for Agent), tool name and a one-line summary, collapsible to show the result; dispatches as a nested card titled by the Reason line with the subagent's own status badge and its own mini-trail inside. Iteration dividers as a centered small label with lines. Auto-scroll with "Jump to latest". Composer at the bottom: a real text input and Send button, disabled, with helper text "Sending to a session arrives in the next slice." Honest, not hidden.

Timeline (web/src/Timeline.tsx): a Gantt of the day: one row per session (machine color), subagent rows nested, bars from start to end or now, tool calls as ticks, waiting periods in `--waiting`. Hour axis on top. Hover shows a tooltip. The existing Scrubber sits under it and drives replay; the whole app follows `t` when scrubbing.

Insights (web/src/Insights.tsx, logic in web/src/insights.ts): computed from state and events, each insight a card with icon, title, one-line evidence, and a suggested rule. Rules to implement: waiting on Josh over 5 minutes; a tool call that failed twice with the same command (tool_done text containing "error" or "failed"); a tool running over 2 minutes; a dispatch with no Reason line; sessions stale; a subagent that made zero tool calls; most used tool today. Plus a "Learned today" panel that lists lessons from GET /api/lessons (server reads lessons.md in the repo root) and a "Rules in force" count. This is the self-improvement surface: what the system saw, and what rule it suggests.

## Shared components

web/src/StatusBadge.tsx: `<StatusBadge status size? />` pill with icon and label in the status color on a 12% tint. `<MachineBadge host />` dot plus name.
web/src/AgentCard.tsx: `<AgentCard session subagent? selected onOpen />`. Card on `--surface`, 12px radius, border; top row: machine dot, project (or agent_type for a subagent), StatusBadge; title: the Reason line for subagents, the ask for sessions, 14px, two lines max; a progress row: current tool icon and summary (or "Finished" / "Waiting: reason"); footer: elapsed, tool count, subagent count as small icon-labels; subagents listed inside as compact rows with their own StatusBadge. Hover raises the card.
web/src/Charts.tsx: `<ActivityChart events range />` (Recharts AreaChart, two series by host, machine colors, no gridlines, soft area fills), `<Sparkline values color />`, `<ToolMix events />` (horizontal bars by tool name). Recharts is installed by the shell builder; charts builder polls for it.
web/src/Tree.tsx: SVG diagram of the selected session: a session node, subagent nodes beneath, the current tool as a leaf, edges labeled with the Reason line (truncated), status colors; nodes are rounded rectangles on `--surface-2`; animated with motion on enter.
web/src/insights.ts: pure functions over State and Event[].
server: GET /api/lessons returns {lessons: [{date, text}]} parsed from lessons.md (one bullet per lesson); GET /api/stats?minutes=60 returns per-minute counts by host and by event name so charts do not reduce 20k events client-side.

## Data

useLive.ts (exists) returns state, connected, live, range, t, setT, goLive. Add `events` (the loaded events array when replay data has been fetched, else null) and `fetchEvents()` so charts and insights can ask for it. Builder for useLive adds this.
Mock: `?mock=1` must show every page populated: two hours of activity, 6 sessions, 9 subagents, several waiting periods, a couple of tool failures, one dispatch without Reason. Mock builder rewrites web/src/mock/events.json.

## File ownership (no git commands, no edits outside your files)

A shell: main.tsx, tailwind.css, index.html, package.json (add recharts), delete Lanes.tsx and Inspector.tsx, keep Palette.tsx and sound.ts.
B overview: Overview.tsx.
C agents page and card: Agents.tsx, AgentCard.tsx, StatusBadge.tsx.
D chat: Chat.tsx.
E charts: Charts.tsx.
F tree: Tree.tsx.
G timeline: Timeline.tsx (Scrubber.tsx stays as is).
H insights: insights.ts, Insights.tsx.
I data: useLive.ts (add events and fetchEvents), server/server.mjs (/api/lessons, /api/stats) plus tests, lessons.md at repo root seeded from today's retro (ten lessons).
J mock: web/src/mock/events.json.

Each builder exports exactly the component names and props above. Until a sibling file exists, stub its import locally with the same props so your file typechecks, then remove the stub when it lands (poll once a minute, up to 8 minutes). Verify with `npx tsc --noEmit` from web/. The shell builder runs the full build and takes screenshots of all five pages in mock mode (1600x1000) to web/screenshots/app-<page>.png.
