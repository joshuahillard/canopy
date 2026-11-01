# Canopy build v1 (2026-11-01 17:10)

Every worker reads this, then CANOPY-V1.md and NOOK-BRIEF.md. The look to match is mockups/canopy-2-chat-panel-v2.png (chat with Canopy panel) and mockups/canopy-3-home-v2.png (Home). Josh approved both. Open them with your image reader before writing UI.

## Josh's words for this round

"These are good, just make sure the animations are good and flowy like leaves but nice to look at." He also wants his GitHub pull requests shown.

## Rules for every worker

- Edit only the files your area owns (table below). Need a change elsewhere: say so in your return, do not make it.
- No git commands. The main session commits each area.
- Motion: import presets from web/src/ui/motion.ts (leafIn, leafStagger, leafSpring, breathe, edgeDraw). Respect useReducedMotion(). No bounce, no spinners flashing, no layout jumps.
- Colors and sizes come from web/src/ui/tokens.css variables. No new hex values except in tokens.css.
- No tabs, no walls of text rows, no chips or tag pills. State shows by color and shape.
- GitHub data: only repos owned by `joshuahillard`. Never query or show any other owner or org.
- Check your own screen: build with `npm run build` in web/, open http://localhost:8790 with Playwright, screenshot, and run axe-core on it. Fix serious and critical axe findings.
- Tests: `npm test` at the repo root for server and shared; `npm run build` in web/ (typecheck plus bundle).
- Never stop a process by image name. Restart the server only with `powershell -File deploy/restart-server.ps1`.
- Return about 150 words: files changed, tests run with pass counts, screenshot path, anything left open.

## Contracts between areas

- `PATCH /api/sessions/:id` body `{model?, mode?}`; model is one of `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`; mode is `bypassPermissions` (Full access), `default` (Ask me), `plan` (Plan). Applies on the next spawn or resume. Owner: area 1.
- `GET /api/metrics` returns `{agentsWorking, waitingOnYou, tokensToday: {byModel: {[model]: number}, total}, costToday, chatsFinished, chatsFailed, medianFirstReplyMs, activity: [{t, byHost: {[host]: n}}], changes: [{text, value}]}`. Handler `export function computeMetrics(state, sessions, now)` in server/metrics.mjs (area 4); route wired in server/server.mjs (area 1).
- `GET /api/pulls?branch=<optional>` returns `{pulls: [{repo, number, title, state, isDraft, url, branch, checks: {passed, total}, additions, deletions, reviewRequested, updatedAt}]}`. Handler `export async function getPulls({branch})` in server/pulls.mjs (area 4), using `gh` with `--owner joshuahillard` only, cached 60 s, empty list on any gh failure. Route wired by area 1.
- Reducer worker shape (area 2): each session and subagent gains `model: string | null` and `tokens: {input, output, cacheRead, cacheWrite}`.
- `web/src/prices.ts` (area 2) exports `costOf(model, tokens)`.

## Areas and file ownership

| # | Area | Worker | Owns |
|---|---|---|---|
| 1 | Session engine and server routes | Codex GPT-6 Astra | server/sessions.mjs, server/sessions.test.mjs, server/claudeAdapter.mjs, server/ws.mjs, server/server.mjs, server/server.test.mjs, server/fixtures/ |
| 2 | Canopy tree | Codex GPT-6 Astra | tailer/, shared/, web/src/Flow.tsx, web/src/FlowPanel.tsx, web/src/flowLayout.ts, web/src/flowLayout.test.mjs, web/src/prices.ts, web/src/RightPanel.tsx, web/src/PrStrip.tsx (new) |
| 3 | Chat pane | Codex GPT-6 Astra | web/src/Chat.tsx, web/src/useSession.ts, web/src/api.ts, web/src/NewSession.tsx, web/src/markdown.tsx (new) |
| 4 | Home | Opus foreman, Sonnet crew | web/src/Home.tsx, web/src/Charts.tsx, web/src/components/, server/metrics.mjs, server/metrics.test.mjs, server/pulls.mjs, server/pulls.test.mjs |
| 5 | Shell, sidebar, settings | Opus foreman, Sonnet crew | web/src/main.tsx, web/src/Sidebar.tsx, web/src/Settings.tsx, web/src/StatusStrip.tsx, web/src/index.html, web/src/ui/ (except motion.ts and tokens.css), web/src/CanopyMark.tsx (new), web/src/Palette.tsx, web/src/shortcuts.ts, web/src/useShortcuts.ts, removal of Agents, Overview, Timeline, Insights, insightsLogic, Scrubber, Tabs, Panes |
| 6 | Renames and token sweep | Cursor Composer 2.5 | web/src/ui/tokens.css, web/tailwind.css, deploy/README.md, README.md: rename display strings "Agent Watch" to "Canopy" (keep scheduled task names and folder names), add a working-glow and leaf status palette to tokens, make the token stacked-bar colors for Opus, Sonnet, Haiku, Codex distinct |
