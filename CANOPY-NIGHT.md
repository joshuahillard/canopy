# Canopy night run, 2026-11-01 to 2026-11-02

Josh's brief, 23:44: keep building Canopy all night. It has to be ready for a whole team in the morning: each teammate runs their own Canopy on their own machine. Very usable, very customizable, meticulous about details, visually stunning. Take inspiration from the big model providers' apps (Claude, ChatGPT, Gemini, Cursor, the Codex app, Linear for boards). Big changes, not small polish.

## Who does what

- Claude drives: plans each slice, builds most of it with Claude workers (Opus for logic, Fable 5.1 for taste-heavy visual work), integrates, verifies, commits.
- Codex Astra (`codex` subagent, `Model: gpt-6-astra`) and Grok 4.7 (`cursor` subagent, `Model: grok-4.7-high`) build design work directly when a slice is design-heavy, and act as adversarial reviewers on every slice. Grok runs in ask mode for reviews and agent mode only when it owns files.
- Grok Build (`grok` subagent) for image mockups only.
- Haiku persona complainers (`foreman-light`, model haiku) after each big slice: 4 to 6 personas, read-only headless Playwright, full complaint list in their reply.
- Every dispatch prompt starts with `Reason: <why this worker and model>` and a `Model:` line.
- Workers own disjoint files and run no git. Commit each worker's files when it returns.

## The loop, one slice per iteration

1. Pick the next slice from the list below (or a higher-value one the last review exposed). Write a five-line slice plan at the bottom of this file under "Night log".
2. Build: split by file ownership, run workers in parallel.
3. Verify yourself: `npm test` at repo root, `node --test web/src/*.test.mjs`, `cd web && npx tsc --noEmit && npm run build`, restart with `deploy/restart-server.ps1` when server files change (startup takes up to 40 s), then headless Playwright screenshots at 1600, 1024 and 768 px. Read the screenshots. A slice is not done until it looks right on screen.
4. Adversarial review: Grok (ask mode) and Codex Astra in parallel on the slice diff, read-only, with the test summary lines pasted in. Fix every confirmed finding.
5. After every second slice, run the persona complainers on the changed screens and fix the high ones.
6. Commit, push `canopy-night`, append results to the Night log, and continue.

## Slices, in priority order

1. Canopy tree, rebuilt as an illustrative tree. Today it is boxes on a line. Josh wants it easy to digest, view and follow. Target: a trunk for the chat, branches that grow out for each dispatched agent (length is time, thickness is tokens, color is engine), leaves for tool calls grouped by kind, a bud that pulses on whatever is running now, a fruit or flower when a branch returns a result. Live growth as events arrive. A Follow mode with one plain sentence narrating what is happening now ("Codex Astra is reviewing Home.tsx, 2 minutes in"). Hover card per branch, click to open the dispatch in the chat, zoom and pan, a minimap for big trees, a time scrubber to replay, a legend, and a plain list view toggle for people who prefer rows. Get three Grok Imagine mockups first, pick one, then build. Fable and Astra can each try the visual in parallel on separate files; keep the better one.
2. Kanban board. Columns Backlog, Doing, Review, Done (editable). Cards link to chats, agents and notes; a chat or dispatch can become a card in one click; drag and drop with keyboard support; filters by machine, model, folder. Store each board as a markdown file in Obsidian Kanban plugin format inside the linked vault, so the same board opens in Obsidian and in Canopy.
3. Obsidian link. Settings picks a vault folder. Save a chat summary to a vault note, open `[[wiki links]]` and vault paths in chats as `obsidian://` links, show notes that mention a chat, and a vault search in the command palette.
4. Dashboards, much better. Josh asked for block graphs like GitHub's contribution calendar and Claude desktop's usage view: a usage block graph (one square per day for the past year, shade by tokens or cost, hover for the day's numbers, model filter) and a repo block graph per repo (commits per day from git log of each repo the chats touched, plus a combined view). Also per-model and per-day cost and tokens, cost budget with a warning line, agent success and failure rates, busiest folders, time saved estimate, a live activity strip. Every tile customizable: add, remove, resize, reorder, choose range. Saved layouts.
5. Team-ready install. No hard-coded `MAIN-PC`, `STREAM-PC`, or `joshb` paths (about 47 references in server, shared, web and tailer today). A config file and a first-run setup screen that detects Claude Code, Codex and Cursor installs, machines and the vault path. A README for teammates with one install command. A Health page showing hooks, tailers and last event per machine.
6. Visual quality pass. Study Claude, ChatGPT, Gemini and Cursor apps: typography scale, spacing, motion, empty states, light theme. Meticulous details: alignment, truncation, focus rings, loading skeletons everywhere.
7. Quality of life, from the list below.

## Quality of life backlog

- Search inside full transcripts with jump to the message.
- Pin, star, rename and tag chats.
- Files changed panel per chat with a diff viewer and open in editor.
- Desktop notification and sound when an agent waits or finishes, with quiet hours.
- Daily cost budget with a warning.
- Export a chat to markdown or straight into the vault.
- Saved prompts and slash commands in the composer.
- Keyboard navigation: j and k through chats, Ctrl+1 to 9 for tabs, ? for a shortcut sheet.
- Reconnect banner and clear error recovery.
- Session replay with a scrubber.
- Copy a chat summary for a teammate.
- First-run tour of three steps.

## Rules

- Branch `canopy-night`, cut from `canopy-v1` at d2694ef. Never commit to main, never force-push. Push after each slice.
- New chat stays on Accept edits by default (Josh's decision 2026-11-01).
- Add CSS only through `web/tailwind.css`; never import `.css` from `.tsx`.
- Never stop processes by image name; restart the server only with `deploy/restart-server.ps1`.
- Scratch goes in `%TEMP%/canopy-night/`; delete it at the end. No screenshots in the repo.
- Read `lessons.md` and the open items in Library Nook `Operations/Handoff/Canopy UI Handoff 2026-11-01 Evening.md` before slice 1.
- If a Claude usage limit hits, finish the current commit, route overflow to Cursor per the routing matrix, and keep going.

## Lanes (added 23:50 at Josh's request to run more terminals)

Three more night sessions run beside you, each in its own git worktree under `~/Documents/Personal/agent-watch-lanes/` and its own branch, with its own test server:
- `board` on `night-board` (port 8791): Kanban board and Obsidian link, slices 2 and 3.
- `dash` on `night-dash` (port 8792): dashboards and block graphs, slice 4.
- `qol` on `night-qol` (port 8793): the Quality of life backlog.
You are the lead on `canopy-night`: you own the Canopy tree (slice 1), then team-ready install (slice 5) and the visual pass (slice 6). Skip slices 2, 3, 4 and 7. At the start of each iteration, read the Lane log at the bottom of each `NIGHT-LANE-<lane>.md` in the lane worktrees, merge every new READY commit into `canopy-night` (`git merge night-<lane>`), resolve conflicts, run the full checks, deploy to 8790, screenshot, push. Only you restart the live server. Each lane writes its summary by 06:30; fold all four into the morning handoff. Lane launcher: `deploy/night-lane.cmd <lane>`.

## Morning, by 07:00

Write `Operations/Handoff/Canopy Night Handoff 2026-11-02.md` in Library Nook: what shipped per slice with commits, what was verified on screen, review results, open items, and what Josh should try first. Leave the app running at localhost:8790 on the newest build.

## Night log

### Slice 1 plan, 23:55: illustrative Canopy tree
1. Contract: `web/src/canopy/treeModel.ts` (Claude) turns a Session into trunk, branches and grouped leaves, with time cutoff for replay and a Follow sentence; unit tests.
2. Three Grok Imagine mockups, pick one; Fable 5.1 builds `canopy/TreeArt.tsx`, Codex Astra builds `canopy/TreeArtAstra.tsx`, same props; keep the better.
3. Opus worker builds the shell `canopy/CanopyTree.tsx`: Tree or List toggle, Follow line, legend, time scrubber; FlowPanel mounts it, old Flow stays as List view.
4. Verify on real sessions with 94, 40 and 21 workers at 1600, 1024, 768 px; Grok and Astra review the diff.
5. Commit, push, log.
