# Flow brief (2026-11-01 15:40)

Josh, looking at the live Agents page: "I loved the tree and the agents going from the first iteration. I don't know what this even means. I want to see trees showing up for each chat and branching out to each of the agents like it was in v1, and each different chat begins a new flowchart agent work tree, and they stack."

So the Agents page becomes stacked flowcharts, and the text lists go away.

## What to build

1. One flowchart per chat (session), stacked vertically, newest chat on top, each in its own Nook glass panel with a compact header (machine dot, project, status badge, short ask, elapsed). The v1 Flow component is restored at web/src/FlowV1.reference.tsx (from commit c17297f); use its node and edge style as the starting point and keep the look consistent with the Nook tokens.
2. Inside each panel: the session node on the left, edges fanning right to one node per subagent (agent_type, status color, the Reason line as the edge label, truncated to 48 chars with the full text on hover). Each subagent node branches to one small leaf for its current or last tool (icon plus one-line summary). Foremen that spawned their own crews show a second level: foreman node, then its crew nodes. Done agents dim to 50%; working agents pulse once when they change; a new node animates in with motion. Layout is computed, no graph library, SVG with smooth curves. Panels grow with the tree and never clip; a chat with 20 agents wraps its nodes into rows.
3. The filter strip stays (All, Working, Waiting, Done) and filters whole chats. Clicking a node selects that session (and opens Chat on double click).
4. Fix the ask text everywhere: ignore UserPromptSubmit prompts that start with "<" (system notifications like <task-notification>) when setting Session.ask, and show "Continuing" instead. This is a reducer change in shared/reduce.mjs with a test.
5. Overview's Agents section shows the same stacked trees in a compact height (nodes only, no labels) so the two pages agree.

## Organization

One foreman owns this (Agents.tsx, Tree.tsx replaced by Flow.tsx and FlowPanel.tsx, Overview's Agents section, reducer fix). Its crew: a builder for the flow layout and SVG, a builder for the panel and page, a builder for the reducer fix and test, a light agent for mock data with a 20-agent chat so wrapping is tested. Commit on return, keep localhost:8790 live-reloading, screenshots of Agents and Overview in mock mode, then a fresh finish review. Josh's verdict is the pass test.
