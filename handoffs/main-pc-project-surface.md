# Handoff: project surface in Canopy (main PC)

Repo: joshuahillard/canopy. Read AGENTS.md, CLAUDE.md and DESIGN.md first. Follow ~/agent-rules/github-workflow.md for lanes, commits and PRs.

## Where things stand (2026-11-07 00:46 ET)

- PR #37 `feat/board-pull-work` (draft): a card moved to a project board's Next column starts a chat in that project, up to the Active list's WIP limit (2 if unset). Code: `server/pullWork.mjs`, `server/vault.mjs` `pullBoards`, `server/server.mjs` `projectFolder` and `pull`.
- PR #38 `feat/project-automations-tab` (draft, this branch): each sidebar project has a Chats / Automations switch. Code: `web/src/projects/ProjectAutomations.tsx`, the `autosOf` / `localFolder` block and the `aw-tree` render in `web/src/Sidebar.tsx`, `openAutomation` and `takeAutomationTarget` in `web/src/automationsRoute.ts`, `useAutomationList` in `web/src/automations/api.ts`. Test: `e2e/project-automations.spec.mjs`.
- Neither PR has had ai-slop-cleaner or CodeRabbit. Josh approved CodeRabbit for #37 only.
- Gates on #38 at handoff: npm test 835 pass / 0 fail, typecheck clean, check:tokens ok, e2e 2 pass, code gate pass.

## The ask

Josh said "i want it all" to these five. Build 1, 2 and 5 on #38. Build 4 on a new lane branched from `feat/board-pull-work`. Item 3 starts as a two-variant screenshot study.

1. Hover actions on automation rows in the sidebar: Run now and Pause/Enable. Use `runNow` and `setEnabled` in `web/src/automations/api.ts`. Follow the chat row's hover "..." pattern in `Sidebar.tsx` (`aw-chat-actions`). Run now should not fire on a single misclick.
2. Under each automation row, show its last run's chat and open it on click. A run stores `sessionId`, which is a managed chat id: open it with `onOpenChat(liveKey(r.sessionId))`, as `web/src/automations/RunHistory.tsx` line 67 does, and reuse its `runChatShown(r)` check. Handle runs whose chat was removed (`server/automations.mjs` line 195-201 removes quiet run chats).
3. A project page: clicking a sidebar project opens a page with its chats, automations, board column and files. The Canopy page already has Chat and Automations modes (`web/src/canopies/route.ts`, `CanopyView.tsx`, `CanopyDetails.tsx`, `CanopyFiles.tsx`, `Habits.tsx`). Canopies and sidebar projects are separate concepts today. Variant A: a sidebar project opens the Canopy page. Variant B: a separate project page. Copy the study pattern in `docs/automations-fold-study/` on branch `docs/automations-fold-study` (commit 186eeb7). Shoot at 1712x1000 and 2560x1440, dark, scale 1. Josh picks before any build.
4. Automation runs land as cards on the project's auto board (`server/autoBoards.mjs`, vault folder `Canopy/Boards/Auto`). First check whether run chats already appear as cards, since runs start managed chats. Decide when an old run card closes.
5. "New automation" in the sidebar opens the template gallery with the project folder set, instead of a blank draft. See `TemplateGallery` and `begin` in `web/src/automations/AutomationsPage.tsx` and the `target.cwd` branch of its `canopy:automation-target` effect.

## Open questions for Josh

- Is this for Josh alone or for the team (Brendon's 11/6 notes asked for team views and shared summaries)? It changes item 3.
- For item 3, should Canopies and sidebar projects merge, or stay separate?
- AGENTS.md points MonoCode reference at `~/Documents/Personal/monocode-ref`. That folder is missing on the work laptop. Check the main PC.

## Gotchas found tonight

- Test servers must override `CANOPY_DATA_ROOT` and `CANOPY_CONFIG`, and delete `CANOPY_DATA` and `CANOPY_SESSIONS`. One run tonight read real data until it was killed.
- Start scratch servers with an absolute path so they can be found and stopped.
- Chats whose cwd is under the system temp folder count as runs and do not show in the sidebar. Put test project folders under the repo's `.e2e-scratch/`.
- The ProjectRow button title is `name: folder`, and the expand chevron's label is `Expand <name>`.
- check:tokens rejects raw px for spacing. Tokens: `--space-1` 4px, `--space-half` 6px, `--space-2` 8px.
- commit-msg hook: subject summary at most 60 chars, every line at most 100 chars.
- Show Josh screenshots by opening them on screen and listing plain file paths. He cannot see file:/// links.
