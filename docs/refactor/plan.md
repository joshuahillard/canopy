# Refactor plan: structure (lane refactor/structure)

Behavior-preserving only. No route, event, setting, config key or on-disk file name changes. Fixes found on the way went to followups.md.

Waves (Composer 2.5 workers through the cursor subagent, one per folder, no git; the lane committed each worker's output after review and ran the gate after each wave):

- Wave 1: server routes, web shell and sidebar, web board, web dashboard, src-tauri.
- Wave 2: server stores and platform (writeAtomic was moved first by the lane so waves 2 and 3 could run together).
- Wave 3: sessions, automations, autoBoards, usage, one worker each.

## Items

| # | File | Change | Covered by | Risk | Status |
|---|---|---|---|---|---|
| 1 | server/server.mjs -> http.mjs | `json`, `readBody`, `cachedJson`, `pack`, `fail` out of the closure | server.test.mjs, e2e | Low | done |
| 2 | server/server.mjs -> static.mjs | MIME and `serveStatic` with its gzip cache as `createStatic(distDir)` | server.test.mjs, e2e | Low | done |
| 3 | server/server.mjs -> phoneRoutes.mjs | `phoneRoute` and `phoneAdmin` as a factory | phone.test.mjs, server.test.mjs | Medium | done |
| 4 | server/server.mjs -> dashboardRoutes.mjs | metrics, pulls, usage, facts, repos routes with the metrics memo; ETags keep the shared version counter | server.test.mjs, usageFacts.test.mjs, e2e dashboard | Medium | done |
| 5 | server/server.mjs -> sessionRoutes.mjs | session, Claude config and chat menu routes | sessions.test.mjs, server.test.mjs, e2e | Medium | done |
| 6 | server/server.mjs | six repeated prefix blocks become one ordered table | server.test.mjs | Low | done |
| 7 | web/src/main.tsx -> appRoute.ts, appPages.tsx | route helpers and lazy pages out of the shell | shell, inboxUi, a11y tests, e2e | Medium | done (two source-reading tests read the new file too; patterns unchanged) |
| 8 | web/src/Sidebar.tsx | state clusters into hooks | sidebar tests, e2e | Medium | skipped: the worker's hooks each had one caller and made the code 7 lines longer; reverted |
| 9 | web/src/useSession.ts -> sessionQueue.ts, transcriptStore.ts | message queue and transcript store out of the hook file | useSession.test.mjs, e2e | Medium | done |
| 10 | connectors/api.ts, setup/api.ts -> request.ts | one `request<T>` for two identical copies | web tests, e2e | Low | done |
| 11 | web/src/board/Board.tsx -> boardEdits.ts, BoardParts.tsx | pure board edits and small parts out | board tests, e2e board | Medium | done; `useBoardData` skipped: load, save and poll share refs and UI state with the rest of Board |
| 12 | web/src/dashboard/facts.ts -> factsStore.ts | loading and `useFacts` out of the query math | facts.test.mjs, e2e | Low | done |
| 13 | web/src/dashboard/timeByProject.ts | `fmtDuration(ms)` is `fmtMinutes(ms / MINUTE)` | web tests | Low | done |
| 14 | src-tauri/src/lib.rs -> server.rs, url.rs | server process and URL helpers out; the updater stays in lib.rs because server/security-desktop.test.mjs reads its endpoint there | cargo test (6), security-desktop.test.mjs, clippy (same 4 warnings as main) | Medium | done |
| 15 | dead code (web) | deleted card.tsx, chart.tsx, dashboard/preview.tsx and 9 unused symbols; unused imports in touched files; token allowlist entries for the deleted files | typecheck, web tests | Low | done |
| 16 | server/vault.mjs -> jsonFile.mjs | `writeAtomic` and its rename retry move out of the vault module; 15 importers updated | vault.test.mjs, store tests | Low | done |
| 17 | readJson | one `readJson` for three copies and two inline reads in server.mjs | module tests | Low | done |
| 18 | fail | one `fail` in http.mjs for 17 copies | module tests | Low | done |
| 19 | platform.obsidianConfig | one copy for setup.mjs and vault.mjs | setup, vault, onboarding tests, new platform test | Low | done |
| 20 | platform.monocodeDb | one copy for monocodeChats.mjs and monocodeImport.mjs | headless, monocodeImport tests, new platform test | Low | done |
| 21 | platform.win, platform.mac, platform.fileManager | projects reveal, chatDelete, topic, contentProject folding, cloudAgents, limits | module tests, new platform test | Low | done |
| 22 | codexAdapter.mjs, contentProject.mjs pathsFromTool, folderPicker.mjs | take the OS as a parameter | n/a | n/a | skipped: already testable per OS |
| 23 | server/sessions.mjs -> sessionLog.mjs, sessionHelpers.mjs | transcript and meta file IO and small pure helpers out | sessions, adapters, handoff, accounts tests | Medium | done; the worker's spawn extraction was reverted (a one-caller function with a 10-field argument that moved the connector env read inside the try) |
| 24 | server/automations.mjs -> automationRules.mjs | validation, migration and schedule math | automations.test.mjs | Low | done |
| 25 | server/autoBoards.mjs -> autoCards.mjs | chat clustering and card text | autoBoards.test.mjs | Low | done |
| 26 | server/usage.mjs -> usageParse.mjs, usageCache.mjs | transcript parsing and cache file IO | usage, usageFacts, history tests | Medium | done |

## Line counts (before -> after)

| File | Before | After |
|---|---|---|
| server/server.mjs | 1159 | 914 |
| server/sessions.mjs | 665 | 610 |
| server/automations.mjs | 655 | 501 |
| server/autoBoards.mjs | 554 | 456 |
| server/usage.mjs | 548 | 328 |
| server/vault.mjs | 427 | 401 |
| server/setup.mjs | 264 | 257 |
| server/projects.mjs | 460 | 458 |
| server/platform.mjs | 92 | 105 |
| server/monocodeChats.mjs | 38 | 32 |
| server/monocodeImport.mjs | 143 | 140 |
| server/canopies.mjs, forest/store.mjs, remoteAgents.mjs | 274, 202, 213 | 273, 201, 212 |
| server/limits.mjs, chatDelete.mjs, topic.mjs, cloudAgents.mjs | 146, 63, 232, 129 | 147, 64, 233, 129 |
| src-tauri/src/lib.rs | 708 | 335 |
| web/src/board/Board.tsx | 999 | 900 |
| web/src/Sidebar.tsx | 896 | 896 |
| web/src/main.tsx | 811 | 701 |
| web/src/useSession.ts | 636 | 589 |
| web/src/dashboard/facts.ts | 562 | 517 |
| web/src/connectors/api.ts, setup/api.ts | 102, 70 | 97, 65 |
| web/src/dashboard/timeByProject.ts | 273 | 272 |
| web/src/components/ui/card.tsx, chart.tsx, dashboard/preview.tsx | 91, 371, 123 | deleted |

New files: server/http.mjs 44, static.mjs 49, phoneRoutes.mjs 56, dashboardRoutes.mjs 63, sessionRoutes.mjs 84, jsonFile.mjs 24, usageParse.mjs 194, usageCache.mjs 36, automationRules.mjs 163, autoCards.mjs 101, sessionLog.mjs 39, sessionHelpers.mjs 22; src-tauri/src/server.rs 334, url.rs 64; web/src/appRoute.ts 94, appPages.tsx 31, sessionQueue.ts 22, transcriptStore.ts 41, request.ts 6, board/boardEdits.ts 39, board/BoardParts.tsx 71, dashboard/factsStore.ts 46.

Whole lane outside docs: 82 files, 1884 lines added, 2373 deleted, net 489 fewer.

## Not in scope, kept

- tools/mono-migrate.mjs: nothing imports it, but it is a script run by hand. In followups.md.
- Formatters that look alike but print differently (`formatTokens` "1.2k" and `fmtTokenCount` "1.2K", `fmtElapsed`, `fmtSecs`): merging them changes screen text.
- Atomic writes that differ (breeze.mjs, remoteAgents.mjs `writePrivate`, usage cache, themes folder rename): moving them to `writeAtomic` changes failure behavior. In followups.md.
- Type exports never imported elsewhere: harmless.
