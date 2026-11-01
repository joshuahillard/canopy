# Canopy v1 (2026-11-01 16:28)

Josh: "You missed the whole point of the features in MonoCode. It is so easy to use, so clear. Just my chat. I want to see the agent worktrees alongside my chat with the worker name, the model it is using, and the tokens it is using in the flow chart card. I want to see my conversations easily, I want a dashboard that is easy to understand. I want to see what's happening, not reading line after line. MonoCode is something I can use all day every day. I want to see my agents working in real time. Stunning and easy for anyone to use. Think about the Claude desktop app, Codex desktop app. Learn through visualization tools, change models and permissions with simple clicks, and actually see what an agentic infrastructure is doing. Data and details drive clear indicators of how the system is working so I can determine what changes need to be made."

The app is Canopy. Three regions and a Home. Nothing else on screen.

## 1 Conversations (left, 280px)

Like the Claude desktop sidebar. A New chat button at the top. Then a plain list: newest first, one row per chat: machine dot, title (first ask, cleaned), relative time, and a small status glyph only when it matters (working spinner, waiting hand). Grouped under Today, Yesterday, Earlier. Search box filters. Right click or hover menu: rename, archive, delete. No projects tree, no counts, no folders in v1. Home sits at the top of the list as a fixed row.

## 2 Chat (center)

Like the Claude desktop app conversation. Josh's messages right-aligned on the raised surface, Claude's replies left in plain prose with markdown rendered (headings, lists, code blocks with copy). Tool activity collapses into one line per step, Claude-desktop style: "Read 3 files", "Ran npm test", "Edited Chat.tsx", with a chevron to expand the detail; never a wall of rows. A dispatch shows as one line "Sent foreman-builder: <Reason>" that highlights the matching card in the Canopy panel on hover. A permission request is a small card with Allow and Deny. Composer at the bottom: text area, Send, Stop while busy, and two click pickers that work: Model (Opus 5.5, Sonnet 5.5, Haiku 5.5) and Permissions (Full access, Ask me, Plan). Picking applies to the next turn; the server honors PATCH {model, mode} and uses them on the next spawn or resume. Header: title (editable), machine, elapsed, tokens and cost for this chat.

## 3 Canopy panel (right, 400px, collapsible)

The live tree for the open chat, the thing Josh liked. One card per worker: worker name (agent_type, or "You" for the main session), model, tokens used (input plus output, formatted 12.4k), status color, current step in one short line, elapsed. Cards connect with curved edges labeled by the Reason line (truncated, full on hover). Foremen show their crews beneath them. Top of the panel: this chat's totals: workers, tokens, cost, time. Cards animate in as workers spawn and dim when done. No text lists.

Tokens per worker come from the transcripts: the tailer posts the `message.usage` fields of each assistant line (input_tokens, output_tokens, cache read and creation) as part of AssistantText events; the reducer sums them per session and per subagent (`tokens: {input, output, cacheRead, cacheWrite}`), and model from the `message.model` field. Main-session cost comes from the session engine's result events when the chat runs in Canopy, else from usage times the published price table in web/src/prices.ts.

## Home (first row of the list)

A dashboard Josh can read in five seconds, built with the dataviz principles: six indicators as large numbers with a one-line trend, each with a small chart: Agents working now, Waiting on you, Tokens today by model (stacked bar), Cost today, Chats finished today vs failed, Median time to first reply. Below: Activity over the last two hours (area by machine), and a "What changed today" panel: lessons added, rules changed (from lessons.md and the Corrections Queue note in the vault via GET /api/lessons), and three suggested changes from the insights rules, each as one sentence with a number. No timeline page, no insights page, no agents page; those are gone in v1. Settings is a gear in the sidebar footer with four controls: default model, default permissions, text size, sound on or off.

## Look

Library Nook tokens and glass (NOOK-BRIEF.md), Inter, 14px body, generous spacing, one accent. Canopy wordmark with a simple leaf-canopy mark (SVG, authored). Every state visible at a glance by color and shape, not by reading. Reduced motion respected.

## Foremen (four at once, each with a crew; commit on return; keep localhost:8790 live)

A. Conversations and Chat: Sidebar.tsx, Chat.tsx, NewSession.tsx, api.ts, useSession.ts, server PATCH model and mode, collapsed tool steps, markdown rendering (add a small markdown renderer dependency), working pickers.
B. Canopy panel: tailer/tailer.py usage and model fields, shared/reduce.mjs tokens and model per worker with tests, web/src/prices.ts, FlowPanel.tsx and Flow.tsx cards with worker, model, tokens, step; panel totals.
C. Home: Home.tsx rebuilt as the six indicators plus activity and "What changed today"; server GET /api/metrics computing them from events and sessions; Charts.tsx additions.
D. Shell and name: main.tsx layout to the three regions plus Home row, Canopy wordmark and mark, index.html title, Settings reduced to four controls, remove Agents, Timeline and Insights routes, StatusStrip reduced to connection and clock, screenshots of Home and a chat with the panel.
