# Chat surface brief (2026-11-01 15:52)

Josh's reframing: "This is going to be a surface for chat that needs functionality similar to Cydonia and MonoCode as the primary, and these functionalities should work with that in mind. I am elevating those features to make it better and built for me. MonoCode (hardbeat920/monocode, usemono.dev) and Cydonia (cydonia.sh) are the inspos, with my color designs and my ideas."

What those two are (from cydonia.sh/compare/monocode and trendshift): desktop apps for running coding agents in tabs and panes. MonoCode: Tauri, TypeScript, Rust backend; a session per tab, panes side by side, file editor, diff review, a git worktree per parallel task, Monos (agents with memory, instructions, scheduled tasks, can start and check sessions), floating chats, source control with PR and issue timelines, multi-provider (Claude, Codex, Cursor, Grok Build, OpenCode and others), remote machines. Cydonia: Rust and GPUI, ACP agents, right panel for files and git changes, articles, boards and tables in the project that agents read and write through MCP, hand a board card or a column to a session.

How MonoCode runs a Claude session (observed on this PC today): it spawns `claude.exe --output-format stream-json --verbose --input-format stream-json --permission-prompt-tool stdio --include-partial-messages ...` per session and talks JSON over stdin and stdout. That is the same mechanism Agent Watch will use.

## Product, restated

Agent Watch is Josh's own MonoCode: the place he opens chats with his agents on both PCs, watches them work, and steers them. Everything else on the board (trees, dashboard, timeline, insights) exists in service of the chat. The look is Library Nook (NOOK-BRIEF.md). Web app served by the Node server for now; Tauri shell is a later slice, so keep the UI free of browser-only assumptions where cheap.

## Layout (MonoCode shape, Nook look)

- Left sidebar 260px: Projects (folders on MAIN-PC and STREAM-PC, grouped by machine with the machine dot), each with its sessions; a New session button; search (Ctrl+K palette). Sessions show status dot, title (first ask, cleaned), elapsed, and a small count of agents.
- Center: tabs, one session per tab, panes can split side by side (two panes minimum supported). Each pane is the Chat page: messages, tool rows, dispatch cards, composer at the bottom. The composer sends for real in phase 2.
- Right panel 380px, collapsible: for the active session, the live agent tree (the flowchart Josh liked), then Files changed (git status of the session's cwd, phase 2), then Details (model, machine, cost placeholder, started).
- Bottom status strip: connection, machines, build time, clock.
- Overview, Timeline and Insights move to a secondary place: a Home tab (first tab, not closable) that holds the dashboard, and the Timeline and Insights become sections in it. Agents page goes away; its trees live in the right panel and in Home.

## Trees, fixed

Josh at 15:49: "sizing for branching and text on work trees are cramped, overlap, and bleed over tiles." Rules: measure text before layout (canvas measureText or a hidden span), node width = text width + 24, min 120 max 260, truncate with ellipsis past 260 and show full text on hover; rows laid out with 16px horizontal and 28px vertical gaps; a chat with more agents than fit wraps to new rows; the SVG viewBox is the computed bounds plus 16px padding and the panel scrolls, never clips; edge labels sit in their own band between rows, never on top of nodes. Run a layout test with a 24-agent session that asserts no two node rectangles intersect.

## Phases

Phase 1 (this round): the layout above with the existing read-only data; trees fixed; the composer still disabled but present; sessions list from the board's state grouped by project and machine; Home tab with the dashboard. Keep live reload.

Phase 2 (next): real sessions on MAIN-PC. Server gains a session manager: POST /api/sessions {cwd, model, prompt} spawns `claude --output-format stream-json --input-format stream-json --permission-prompt-tool stdio --include-partial-messages` in that cwd, keeps it alive, streams its JSON to the UI over a WebSocket, accepts user messages from the composer, and turns permission prompts into "Waiting on you" cards with Allow and Deny buttons. Sessions survive the browser closing (the process belongs to the server). Resume: `claude --resume <id>` for sessions the server knows. STREAM-PC: the same server code runs there as "Agent Watch Node" and MAIN-PC's UI connects to both, so a project on STREAM-PC opens a chat that runs on STREAM-PC. Hooks and tailers keep feeding the trees.

Phase 3: Codex and Cursor sessions through their CLIs the same way; a git worktree per session on request; Files changed with diff review; boards (Cydonia idea) backed by the vault's Pipeline folder; Tauri shell.

## Organization for phase 1

Three foremen at once with crews: (1) Shell foreman: sidebar, tabs, panes, right panel, status strip, Home tab wiring, Palette. (2) Tree foreman: measured layout, wrapping, no-overlap test, panel scroll, the compact variant for Home. (3) Chat foreman: Chat pane polish for a primary surface (message density, tool rows, dispatch cards, composer), plus the sessions list data (grouping, titles, cleaning asks that start with "<"). Commit each area on return, keep localhost:8790 live-reloading, screenshot the three main states (Home, a chat with its tree, two panes), finish review, Josh's verdict.
