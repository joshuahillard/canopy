# Refactor plan: structure (lane refactor/structure)

Behavior-preserving only. No route, event, setting, config key or on-disk file name changes. Fixes found on the way go to followups.md.
Line counts before are in lines-before.txt; the after column is filled when each item lands.

Waves (one Composer 2.5 worker per folder, no git; the lane commits each worker's output and runs the gate after each wave):

- Wave 1: server routes (server.mjs), web shell and sidebar, web board, web dashboard, src-tauri.
- Wave 2: server stores and platform (shared JSON file helpers, OS branches into platform.mjs).
- Wave 3: big server modules (sessions, automations, autoBoards, usage), one worker each.

Status key: todo, done, skipped (with reason).

## Wave 1

| # | File | Change | Why | Covered by | Risk | Status |
|---|---|---|---|---|---|---|
| 1 | server/server.mjs -> server/http.mjs | Move `json`, `readBody`, `cachedJson`, `pack` and the `fail(status, message)` error helper out of the createServer closure into one module | They hold no server state; route modules need them | server.test.mjs (every route), e2e | Low | todo |
| 2 | server/server.mjs -> server/static.mjs | Move MIME, `serveStatic` and its gzip cache into `createStatic(distDir)` | Static serving is its own job | server.test.mjs static and CSP tests, e2e (every page load) | Low | todo |
| 3 | server/server.mjs -> server/phoneRoutes.mjs | Move `phoneRoute` and `phoneAdmin` into a factory that takes phone, the Tailscale host getter and serveStatic | Phone pairing is a feature, not server core | phone.test.mjs, server.test.mjs phone cases | Medium (cookie and 403 order) | todo |
| 4 | server/server.mjs -> server/dashboardRoutes.mjs | Move `/api/metrics`, `/api/pulls`, `/api/usage`, `/api/usage/facts`, `/api/repos`, `/api/repos/day` with the metrics memo | One block of lazy dashboard modules | server.test.mjs metrics and usage cases, usageFacts.test.mjs, e2e dashboard | Medium (ETag versions share one counter: pass `nextVersion`) | todo |
| 5 | server/server.mjs -> server/sessionRoutes.mjs | Move `sessionRoute`, `configRoute` and the `/api/chats/*` handlers | Chat control routes in one place | sessions.test.mjs, server.test.mjs session cases, e2e chat specs | Medium | todo |
| 6 | server/server.mjs | Replace the six repeated "prefix, cross-site 403, module.handle" blocks with one table loop | Same five lines six times | server.test.mjs cross-site cases | Low | todo |
| 7 | web/src/main.tsx | Move route helpers (Route, parseRoute, buildSearch, syncUrl, readListFilter, readTabs, chatKnown) and the lazy page list to their own modules; App keeps its state | 811 lines, one component | shell.test.mjs, a11y.test.mjs, e2e canopy, tabs, fresh | Medium (source-reading tests read main.tsx) | todo |
| 8 | web/src/Sidebar.tsx | Move self-contained state clusters (folders, collapse and filter persistence, handoff flow) into hooks in sidebar modules | 896 lines, one component | numbers.test.mjs, panel5.test.mjs, sidebarRows.test.mjs, e2e chatlist, projects, contextmenu | Medium | todo |
| 9 | web/src/useSession.ts | Move the queue persistence and transcript store out of the hook file | 636 lines; the hook is 390 | useSession.test.mjs, e2e chat specs | Medium | todo |
| 10 | web/src/connectors/api.ts, web/src/setup/api.ts | One shared `request<T>` instead of two identical copies | Exact duplicate | connectors and setup web tests, e2e connections | Low | todo |
| 11 | web/src/board/Board.tsx | Move pure board edits (moveCard, moveList, helpers) and the small components (ColumnScroll, FilterMenu, Empty, Skeleton) out; move data loading and save into a `useBoardData` hook | 999 lines | e2e board.spec, board web tests | Medium | todo |
| 12 | web/src/dashboard/facts.ts | Split into types and loading (useFacts, store) and the query math (filter, breakdown, metrics) | 562 lines, two jobs | facts.test.mjs, e2e dashboard, timeproject | Low | todo |
| 13 | web/src/dashboard/timeByProject.ts | `fmtDuration(ms)` calls `fmtMinutes` instead of repeating it | Same output | timeByProject and usageMath tests | Low | todo |
| 14 | src-tauri/src/lib.rs | Split into modules: server process (spawn, health, restart), URL helpers, updater; lib.rs keeps `run` | 708 lines | cargo test (lib.rs tests move with their code), desktop workflow build on Windows and macOS | Medium (no Rust in npm test) | todo |
| 15 | Dead code (web) | Delete symbols only defined and never used: canopy/lanes.ts USAGE_MISSING, CanopyMark.tsx CanopyWordmark, connectors/inboxModel.ts InboxSeenEntry, dashboard/UsageCharts.tsx TokenBasis, mock/sessionMock.ts mockDelete and mockGet, qol/MarkUI.tsx MarksNav, sidebarRows.tsx AGE_KEY and machineReachDot. Delete unimported files components/ui/card.tsx, components/ui/chart.tsx, dashboard/preview.tsx | Proven by search: no import and no other reference | typecheck, web tests | Low | todo |

## Wave 2

| # | File | Change | Why | Covered by | Risk | Status |
|---|---|---|---|---|---|---|
| 16 | server/vault.mjs -> server/jsonFile.mjs | Move `writeAtomic`, `RENAME_RETRY` and the rename retry out of the vault module; add `readJson(file, fallback)`; update the 15 importers | A general file helper lived in the Obsidian vault module | vault.test.mjs, every store test | Low | todo |
| 17 | canopies.mjs, forest/store.mjs, remoteAgents.mjs and inline `try { x = JSON.parse(fs.readFileSync(...)) } catch {}` reads | Use `readJson` | Three identical copies plus inline repeats | the module tests | Low | todo |
| 18 | 17 copies of `fail(status, message)` | Import the one in http.mjs | Same one line 17 times | module tests | Low | todo |
| 19 | setup.mjs and vault.mjs `obsidianConfig` | One `platform.obsidianConfig` | Identical OS branch in two files | setup.test.mjs, vault.test.mjs, onboarding.test.mjs | Low | todo |
| 20 | monocodeChats.mjs and monocodeImport.mjs `defaultFile` | One `platform.monocodeDb` | Identical OS branch in two files | headless.test.mjs, monocodeImport tests | Low | todo |
| 21 | projects.mjs reveal command, chatDelete.mjs and topic.mjs case folding, cloudAgents.mjs and limits.mjs OS checks | Use `platform` (`win`, `mac`, a path-fold helper, a reveal command) | OS branches belong in platform.mjs | projects, chatDelete, topic, cloudAgents, limits tests | Low | todo |
| 22 | codexAdapter.mjs, contentProject.mjs, folderPicker.mjs | Leave: they take the OS as a parameter with `process.platform` as the default so tests cover both branches | Already injectable | n/a | n/a | skipped: already testable per OS |

## Wave 3

| # | File | Change | Why | Covered by | Risk | Status |
|---|---|---|---|---|---|---|
| 23 | server/sessions.mjs | Move the transcript log (save, readLog, loadLog) and the child process spawn into their own modules | 665 lines | sessions.test.mjs (935 lines), adapters, handoff, accounts tests | Medium | todo |
| 24 | server/automations.mjs | Move trigger validation and migration (cleanTrigger, clean, migrate, legacy) and `nextDue` into automationRules.mjs | 655 lines; the rules are pure | automations.test.mjs | Low | todo |
| 25 | server/autoBoards.mjs | Move chat clustering and card text into a pure module; keep sync and archive | 554 lines | autoBoards.test.mjs | Low | todo |
| 26 | server/usage.mjs | Move the transcript line parsers (claudeLine, codexLine) and the cache read and write out | 548 lines | usage.test.mjs, usageFacts.test.mjs, history.test.mjs | Medium | todo |

## Not in scope, kept

- tools/mono-migrate.mjs: nothing imports it, but it is a script run by hand. Listed in followups.md.
- Formatters that look alike but print differently (`formatTokens` "1.2k" vs `fmtTokenCount` "1.2K", `fmtElapsed`, `fmtSecs`): merging them changes screen text.
- Atomic writes that differ (breeze.mjs has no rename retry, remoteAgents.mjs writes mode 0600, usage.mjs is async, themes.mjs renames a folder): moving them to `writeAtomic` changes failure behavior. Listed in followups.md.
- Type exports never imported elsewhere: harmless and some document the API; not worth the churn.
