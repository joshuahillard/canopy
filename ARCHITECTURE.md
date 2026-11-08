# Canopy architecture

## What Canopy is

Canopy shows every live agent session and subagent on your machines in one page. Agent hooks send each event to a small Node server on your computer. The server keeps the live state and pushes changes to the page within a few seconds. The page shows what each session was asked, which tool it runs, its subagents and its last reply, and lets you start and steer chats. Each person runs their own Canopy on their own machine. (From README.md.)

## Process layout

- Server: `server/server.mjs`. `createServer` builds the HTTP and upgrade handler. `main` reads the environment, replays the event files and listens on `PORT` (default 8790).
- Hooks and tailer: `tools/install_hooks.py` POSTs each event to `/hooks/<Event>`; `tailer/tailer.py` polls Claude transcripts and posts assistant text to `/hooks/AssistantText`.
- Desktop shell: `src-tauri/` (`src/lib.rs` window, tray and updater; `src/server.rs` local server process; `src/url.rs` URL helpers; `src/main.rs`; `ui/index.html`). A window over the live server. It reads the server URL from `server.json` in the app config folder.
- Web: `web/` (esbuild and Tailwind). `web/build.mjs` writes `web/dist`. `npm run build` in `web/` runs `tsc --noEmit` first.

## Data flow

Hook POST to `/hooks/*` -> appended to the UTC day file in `events/` -> `shared/reduce.mjs` `reduceAll` builds state -> `slimState` (`server/slim.mjs`) -> `/api/state` (cached JSON, ETag) and `/api/stream` (SSE `state` and `event` messages) -> `web/src/useLive.ts` (`EventSource('api/stream')`). Chat sessions use WebSocket `/ws/sessions/:id` (`useSession.ts`, `api.ts`). The terminal uses `/ws/terminal`.

## Server modules

| Module | Role |
|---|---|
| server.mjs | `createServer` (hook intake, live state, `/api/stream`, replay, route order); `main` (listen on PORT) |
| http.mjs | `json`, `readBody`, `cachedJson`, `pack` and `fail(status, message)` for every route module |
| static.mjs | Serves `web/dist` with CSP and a gzip cache |
| phoneRoutes.mjs | Phone pairing pages, Face ID unlock and Settings > Phone access routes |
| dashboardRoutes.mjs | `/api/metrics`, `/api/usage`, `/api/usage/facts`, `/api/repos`, `/api/pulls` |
| sessionRoutes.mjs | `/api/sessions`, `/api/config/*` and the chat menu's `/api/chats/*` |
| jsonFile.mjs | `readJson` and `writeAtomic` (temp file, rename, retry on a Windows lock) |
| eventLog.mjs | Day-file JSONL reads, clipping, dedupe of late events |
| httpGuard.mjs | Cross-site, proxy and CSP helpers |
| platform.mjs | Every OS-specific choice: data root, python, curl, process-tree kill, env names, Obsidian and MonoCode config paths, file manager |
| auth.mjs | Access token and loopback address check |
| setup.mjs | Reads and writes `canopy.json`; machine list; hook detection and repair |
| sessions.mjs | Session manager for chats Canopy runs (spawn, resume). Transcript and meta files in `sessionLog.mjs`, small helpers in `sessionHelpers.mjs` |
| ws.mjs | WebSocket accept and frames for session streams |
| terminal.mjs | `/ws/terminal` pseudo-terminal socket |
| slim.mjs | Trims finished chats' trails for `/api/state`; dashboard totals stay the same |
| history.mjs | Hides chats that started before `historySince` |
| search.mjs | Text search over events for `/api/search` |
| projects.mjs | Sidebar projects in `projects.json`; never touches project folders |
| titles.mjs | Short chat titles from a headless Haiku call, saved to `titles.json` |
| engines.mjs | Finds agent CLIs and models per machine; cached in `engines.json` |
| claudeAdapter.mjs, codexAdapter.mjs, cursorAdapter.mjs | Model lists and CLI argument builders |
| handoff.mjs | Moves a Claude chat to another machine through GitHub staging |
| board.mjs, vault.mjs | Board parse and serialize; vault config (`vault.json`) and vault routes |
| automations.mjs, automationRules.mjs | Automation runs and routes; trigger validation, migration and schedule math |
| autoBoards.mjs, autoCards.mjs | Auto board planning, sync and archive; chat clustering and card text |
| usage.mjs, metrics.mjs | Token usage scan and dashboard metrics. Transcript line parsing in `usageParse.mjs`, the cache file (version 8) in `usageCache.mjs` |
| shellUpdate.mjs | Serves desktop shell updates from the private release |

## Key web modules (web/src)

| Module | Role |
|---|---|
| main.tsx | App shell: sidebar, chat pane, right panel, palette, status strip, shortcuts. URL routes in `appRoute.ts`, lazy pages in `appPages.tsx` |
| Chat.tsx | Chat view. Row model in `chatRows.ts`, tool steps in `ChatSteps.tsx`, composer and permission card in `Composer.tsx` |
| Sidebar.tsx | Chat and project list. Row model in `sidebarRows.tsx`, menus and dialogs in `sidebarMenus.tsx` |
| useLive.ts | SSE connection to `api/stream`, live state, reconnect backoff, `?mock=1` demo |
| useSession.ts | Session WebSocket and session history. Queued messages in `sessionQueue.ts`, the shared transcript store in `transcriptStore.ts` |
| api.ts | Fetch and WebSocket helpers for `/api/*` and `/ws/sessions/*`; `request.ts` is the JSON fetch for connectors and setup |
| Home.tsx | Home view and dashboard widgets. Facts load in `dashboard/factsStore.ts`, query math in `dashboard/facts.ts` |
| board/Board.tsx | Board page. Pure edits in `boardEdits.ts`, small parts in `BoardParts.tsx` |
| board/, canopy/, dashboard/, projects/, qol/, settings/, setup/, statusbar/, terminal/, ui/, vault/, connectors/, updates/, mascot/, live/ | One folder per feature area |

## Where state lives on disk

The data root comes from `server/platform.mjs`. Windows: `%LOCALAPPDATA%\CanopyData` (legacy AgentWatch folder kept). Mac: `~/Library/Application Support/CanopyData`. Linux: `~/.local/share/CanopyData`. `CANOPY_DATA_ROOT` overrides it.

- `events/YYYY-MM-DD.jsonl`: one file per UTC day (`dayFile` in eventLog.mjs). Replayed on start.
- `sessions/`: chat session logs.
- `canopy.json`: setup config. `CANOPY_CONFIG` overrides the path.
- `projects.json`, `titles.json`, `engines.json`, `vault.json`: written one level above `events/`.
- `usage-cache.json`: usage totals cache. `CANOPY_USAGE_CACHE` overrides it.

## How to test

- `npm test` (root): `node --test` over `shared/*.test.mjs`, `server/*.test.mjs`, `server/connectors/*.test.mjs` and `deploy/*.test.mjs`.
- `npm run test:web`: web unit tests, `node --test` over `web/src/**/*.test.mjs`.
- `npm run test:py`: Python unit tests in `tools/` and `tailer/`.
- `cd web && npm run build` (typecheck, then `build.mjs`).
- The `loop.yaml` gate runs root, web and Python tests plus typecheck and check:tokens; CI runs the same line. It does not run the web build, so build `web/dist` separately before e2e.
- `e2e/`: Playwright specs, configured by `playwright.config.mjs` at the repo root. Run them from WSL with the command in `CLAUDE.md`.

## Conventions

- OS-specific code goes in `server/platform.mjs`. Cover both branches in tests.
- Stop processes by PID. Never kill node by image name (`deploy/README.md`).
- Scratch servers use port 8807, never 8790.
- Tests use temp folders and never touch real event data or `~/.claude`.
- Agent dispatch prompts start with a `Reason:` line. Canopy shows it in the decision trail (README).
