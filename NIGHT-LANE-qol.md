# Night lane: Quality of life

You are one of four parallel Canopy night sessions. Read ../../agent-watch/CANOPY-NIGHT.md (in this worktree it is ./CANOPY-NIGHT.md) for the goal, workers, review rules and quality bar. Everything there applies, with these lane rules on top.

## Your lane
The Quality of life backlog in CANOPY-NIGHT.md, in this order: search inside full transcripts with jump to message; pin, star, rename and tag chats; desktop notification and sound when an agent waits or finishes with quiet hours; export a chat to markdown; saved prompts and slash commands in the composer; keyboard navigation and a ? shortcut sheet; reconnect banner; copy chat summary; files changed panel with diffs.

## Files you own
web/src/Chat.tsx composer and header areas, web/src/Palette.tsx, web/src/shortcuts.ts, web/src/useShortcuts.ts, web/src/sound.ts, web/src/chatActions.tsx, new files under web/src/qol/*, server/search.mjs and tests. Avoid web/src/canopy/*, Flow*.tsx and FlowPanel.tsx: the lead owns the Canopy tree.
Add new files freely inside your area. For shared files (server/server.mjs, web/src/main.tsx, web/src/Sidebar.tsx, web/tailwind.css) make the smallest change possible: one import and one registration line, or a clearly fenced CSS block headed with your lane name. The lead session resolves merge conflicts.

## Branch and merge
- You are on branch night-qol in worktree /c/Users/joshb/Documents/Personal/agent-watch-lanes/qol. Commit here, push with git push -u origin night-qol. Never commit to canopy-night, canopy-v1 or main. Never force-push.
- At the start of each slice, run git merge canopy-night to pick up the lead's work; fix conflicts in your own files.
- After each finished, reviewed slice, append a line "READY <commit> <one-line summary>" to the Lane log below and push. The lead merges READY commits into canopy-night and deploys to localhost:8790.

## Your own test server
Never restart or touch the live server on port 8790. Build with cd web && npm run build, then run your own server from this worktree:
PORT=8793 AGENT_WATCH_DATA=%TEMP%/canopy-night/qol-data node server/server.mjs
Before the first run, copy %LOCALAPPDATA%/AgentWatch/events into %TEMP%/canopy-night/qol-data so you never write to real state. Stop your server by the PID on port 8793 only. Screenshot at http://localhost:8793.

## Lane log

## Session mode (added 23:55, Josh)
A supervisor now runs this lane as a chain of fresh sessions, one slice each, so context stays small. If you are the old /loop session: finish and commit your current slice, push, add the READY line, then create the empty file .night-ready-qol in this worktree root and stop scheduling wakeups; the supervisor retires you. If you are a fresh session: do exactly one slice, keep subagents in the foreground, and leave the Lane log good enough for the next session. The time limit is gone: keep going until the main repo has NIGHT-GATE-PASSED (see Sentiment gate in CANOPY-NIGHT.md). Hold every screen to the Major corp bar in CANOPY-NIGHT.md. Read CANOPY-NIGHT.md from the main repo at /c/Users/joshb/Documents/Personal/agent-watch/CANOPY-NIGHT.md, since your worktree copy is older.

## Freeze (added 23:56, Josh)
Feature freeze at 04:15: after that only bug fixes and tests for your features, with READY lines. Add Playwright end-to-end tests for every feature you built under e2e/qol.spec.* in your branch so the lead can run them. See Release testing before 06:00 in the main CANOPY-NIGHT.md.

### Slice 1: transcript search with jump to message (00:00 to 00:50)
- Plan: server search over saved prompts and replies, palette "In messages" group with snippets, open the chat and scroll to the message with the words highlighted.
- Built: server/search.mjs and /api/search; Palette.tsx message hits; qol/search.ts and qol/useJump.ts (CSS Custom Highlight API, jump flash).
- Verified: npm test 120/0, web tests 40/0, tsc and build clean. Screenshots at 1600, 1024, 768: hits shown, jump lands with 3 highlights, no page errors.
- Review: Codex 5 findings, Grok 4 findings, all fixed (turn-scoped Stop dedupe, capped replies, agent hits land on the dispatch, load earlier until the hit renders, index clamp, route guard).

### Slice 2: pin, star, rename and tag chats (00:50 to 01:30)
- Built: qol/chatMarks.ts store, qol/MarkUI.tsx (menu items, tag editor in a portal, badges, Starred and tag filters), rename for every chat, header star and pin buttons, pinned chats first. Fixed a see-through chat list drawer at 768 px (Tailwind never emits bg-[var(--bg)]).
- Verified: screenshots at 1600, 1024, 768.
- Review: Codex 6 findings, all fixed.

### Slice 3: desktop notifications and sound with quiet hours (01:30 to 02:10)
- Built: Settings > Notifications (desktop switch with permission states, waiting, finished, agent returned, only in background, sound, quiet hours with times, test buttons); qol/notify.ts and qol/useNotifications.ts; quiet hours also silence tones.
- Verified: headless with a stub Notification: a waiting chat fires "Waiting on you: <title>"; with the tab hidden a finished turn fires once and does not repeat on return.
- Review: Codex 3 findings, all fixed (own stream while hidden, baseline reset after scrubbing, permission refresh).

READY 1579789 Transcript search with jump, pin/star/rename/tag chats, desktop notifications with quiet hours (Codex reviewed all three, Grok reviewed search)

### Slices 4 to 8 (02:10 to 03:40, clock on this PC read 00:00 to 00:30; see note)
- Slice 4, export: chat header Share menu with Copy summary for a teammate (ask, latest reply, agents, files changed, usage), Copy as markdown, Download markdown file. Verified: summary copied and a 54 KB markdown file downloaded from a real chat.
- Slice 5, saved prompts: "/" at the start of the chat composer or the New chat box lists saved prompts (seeded /review, /tests, /handoff, /explain); Enter or Tab inserts; manager dialog to add, edit, delete; bookmark button saves the current text. Verified at 1600 and 768.
- Slice 6, keyboard: j and k move through chats, Ctrl or Alt+1 to 8 pick a tab and 9 the last, ? opens a shortcut sheet with every binding. Escape fix in web/src/useShortcuts.ts: Stop no longer swallows Escape, so menus, popovers and the board close on Escape (board lane open item 2).
- Slice 7, reconnect banner: shows after 2.5 s without the live stream, probes the server with backoff, reconnects the moment it answers, says whether the server or only the stream is down, confirms Back online. Verified by stopping and restarting the 8793 server.
- Slice 8, files changed: header button opens every Edit, Write and MultiEdit in the chat, subagents included, as folded line diffs with a filter, temp files last, Open in VS Code and Copy path. Verified: 49 files on a real chat at 1600 and 768.
- Extra, first-run tour: three steps in a corner card with a ring, shown once, Take the tour in the shortcut sheet, skipped when navigator.webdriver is set so e2e runs are not covered by it.
- Reviews: Codex on 4 and 5 (6 findings), Codex on 6 to 8 (5 findings), Grok on 2 and 3 (4 findings), all fixed. Persona pass 2: 23 complaints; fixed the ones in this lane (? on other layouts, files filter, partial labels, path truncation, wrapping). Home page complaints for the lead: Tokens today 0 and Estimated cost $0.00 while a chat header shows 2.1m tokens; Working now 5 while the Working list shows 3; Waiting card truncates to "Hand...".
- Tests at 16bb8a3: npm test 120 pass, web node tests 46 pass, tsc and build clean.
- Grok on 4 to 8 (5 findings), all fixed in 1b32d3f. Shared-file change: web/src/ui/GlassOverlay.tsx keeps onClose in a ref, because a fresh onClose each second pulled focus back to the opener in every dialog (Palette and Settings passed stable callbacks, so they hid it).

READY 1b32d3f Export and copy summary, saved prompts and slash menu, keyboard j/k, tab digits and ? sheet, Escape fix, reconnect banner, files changed panel with diffs, first-run tour

### Slices 9 to 12 (00:30 to 00:40 on this PC's clock)
- Slice 9: unread markers (dot and bold title when a chat stopped after you last looked; Mark all as read in the list header; times come from the server's events) and Copy link to this reply (?chat=<key>&at=<ts> opens the chat and flashes that reply).
- Slice 10: Find in this chat (Ctrl+F only while a chat is open; marks every match with the Custom Highlight API, Enter and Shift+Enter step, pages in earlier live history). New `scope` field on bindings in shortcuts.ts so a binding can claim keys only on one view.
- Slice 11: palette commands for shortcuts, find, saved prompts, notification settings, mark all read and the tour; e2e/qol.spec.mjs with 8 Playwright checks on a seeded scratch server (run: web/node_modules/.bin/playwright test e2e/qol.spec.mjs --workers=1 after the web build; 8 passed in 11 s).
- Slice 12: daily budget warning at 80% and 100%, in app and on the desktop; reads and writes the dashboard lane's key canopy.dashboard.budget, so the budget set on either screen drives both.
- Reviews: Codex on 9 (4 findings, 3 fixed), Codex on 10 and 11 (4 findings, all fixed, including Escape in the find box stopping a running turn: Escape now stops a turn only from the composer). Grok on 9 to 11 pending.
- Open for the lead: a message link or palette hit for a chat older than the two days the live state replays shows "Chat not found" (chatKnown in main.tsx needs the state or a live session).
- Slice 13: composer drafts kept per chat (canopy.drafts, newest 50), message time on hover, Alt+Up and Alt+Down move between your own messages. Verified headless; e2e 8 passed.
- Next: fix Grok's findings on 9 to 11 when they land, READY line, persona pass 3 on unread, find, budget, tour, palette commands and drafts, then Codex and Grok on 12 and 13.
- Merged canopy-night e174ca6 (lead's merge of 1b32d3f plus board and dash lanes); one import conflict in Sidebar.tsx, resolved. Both e2e suites together: 15 passed. npm test 147 pass, web tests 48 pass.
- Grok on 9 to 11: 5 findings; 3 were already fixed by the Codex round, the other 2 fixed in 13fbd95.
- For the lead, layout bug at 1280 px: menu 216 + list 300 + chat minimum 480 + panel 400 = 1396 px, so the grid is wider than the window, the panel ends about 116 px off screen and its resize handle (left = 100% minus 400 px) sits on the chat header buttons. Measured: center column ends at 996 px, splitter at 877 px, Files changed button at 865 to 897 px. Switching the panel to overlay mode when it does not fit fixes the overflow but covers the chat, so I left web/src/layout.tsx alone; shrinking the panel or the chat minimum is a layout call for the lead.

READY 13fbd95 Unread markers, message links, find in chat, palette commands, budget warning, drafts, turn keys, e2e/qol.spec.mjs
- Codex on 12 and 13: 5 findings, 4 fixed in 15a40db (budget follows the dashboard's edits in the same tab and drops yesterday's warning, drafts flush on leave, Alt+Up and Down stay with text boxes). Not fixed: the budget day uses the browser's date while costToday uses the server's; they match when a teammate runs their own Canopy.
- Persona pass 3: 16 complaints; fixed the 6 in this lane. For the lead: at 768 px Home clips "Hand...", "Quieter than last h..." and the rail label "Machine"; three chats share the title "Night lane slice run" with only the repo tag to tell them apart.

READY 14bb8c4 Budget, draft and turn-key fixes from Codex, persona pass 3 fixes
- Slice 15: @ file mentions in the chat composer and New chat box. GET /api/files lists files only for folders a chat already runs in (404 for any other folder, checked with C:\Windows). Codex: 5 findings, all fixed in 5aef590, including two P1s: git now runs with core.fsmonitor and core.untrackedCache off so a repo's config cannot start a command, and the fallback walk is async with budgets so a huge tree cannot stall the server.

READY 5aef590 @ file mentions with server-side folder allow list and safe git listing
- The first e2e run after 5aef590 failed once in the star and pin test (37 s run while the PC was busy); three reruns of both suites passed 15 of 15. Raised the QoL spec's expect timeout to 10 s in b2178a4.

READY b2178a4 @ file mentions (supersedes 5aef590), e2e timeout
- Slice 16: palette commands for the open chat (copy summary, copy or download markdown, files changed); Up in an empty composer recalls your last message.
- Grok on 12 to 15: 4 findings, all fixed in f3d730e (git errors other than no repo or no git list nothing, so the walk never skips .gitignore inside a repo; Ctrl+Enter is not taken by the @ or / menus; turn keys jump at once and page back past the oldest shown turn).

READY f3d730e Palette chat commands, Up to recall, Grok fixes for slices 12 to 15
- Merged canopy-night fb34f2d. npm test 163 pass, web tests 53 pass, e2e qol 8 of 8. For the lead: e2e/board.spec.mjs 'chat header shows mentions and saves the chat to a note' now fails at Playwright's default 1280 px, because the new panel rule (room under 320 px makes the panel an overlay) puts the open panel over the chat header, and the overlay intercepts the click on Save to vault. Running the board spec at 1600 px or closing the panel first would pass it; the layout choice is yours.
- Slice 17: While you were away card. After 5 minutes or more in the background it lists chats whose activity moved and that now wait, finished or ended, plus agents that returned; each opens its chat. Codex: 2 findings, both fixed in c9d747a.

READY c9d747a While you were away card
- Slice 18: select several chats with Ctrl or Shift click, then star, pin, tag, mark read or archive them from a bar at the bottom of the list; Esc clears. Also fixed a real race found by e2e: Enter in the tag editor right after typing could add nothing. e2e/qol now retries once (other lanes load this PC at night).

READY 34aa677 Multi-select with bulk actions, tag editor Enter race fix
- Codex on 18: 5 findings, all fixed in 7de36ee.

READY 7de36ee Multi-select review fixes
- Incident 01:43: the persona pass 4 agent (Haiku) ran rm -rf on %TEMP%/canopy-night instead of its own qol-personas4 folder. Only lead/panel/slow-laptop and qol-data logs survived. Lost: my test data copy and scratch scripts, and any lead, board or dash scratch kept there. Real state in %LOCALAPPDATA%/AgentWatch and the vault was not touched. I rebuilt qol-data from a fresh copy, restarted 8793, and messaged the lead and board sessions; the dash session was not listed, so this entry is its notice. Lesson added to lessons.md.
- Persona pass 4: 13 complaints; fixed the ones in this lane in 7c23408 (bulk bar one row, tag box Add button and hint, shortcut labels, @ menu hint). For the lead: Home at 1024 px still truncates the waiting card (Hand..., MAIN...) and wraps the headline to five lines.

READY 7c23408 Persona pass 4 fixes
- Grok on 16 to 18: 5 findings, all fixed in a621026.

READY a621026 Grok fixes for slices 16 to 18
- Slice 19: axe-core (WCAG 2.1 AA) over 12 QoL surfaces: list with unread, bulk bar, palette hits, shortcut sheet, tag editor, notification settings, chat header, files dialog, export menu, find bar, slash menu, file menu. Fixed 3 contrast failures and one critical aria-required-children in Settings (heading inside the tablist). e2e/qol.spec.mjs gains an axe test (9 checks). The flaky tag test was a real bug: Add tags closed the menu and refocused its button one frame later, which could pull focus out of the tag box; fixed. 4 runs in a row, 9 of 9, no retries.
- For the lead: the e2e scratch server shows real usage numbers on Home (for example $29.63 today, a year of usage blocks), so the dash lane's usage reader reads the real ~/.claude transcripts even when AGENT_WATCH_DATA points at scratch.

READY 8484fb0 Accessibility sweep, tag editor focus fix
- Slice 20, from Sentiment panel 1 high item 9: the chat header no longer prints "Tokens unavailable, Cost unavailable"; it shows what is known and says "No usage saved" once when nothing is. New runaway-cost signal: any working chat that spends more than $5 (setting in Notifications, 0 is off) in 10 minutes gets an in-app warning and a desktop notification, at most once per 10 minutes per chat. Server search timed at 37 to 141 ms over 200,000 synthetic events.

READY 379754e Header usage labels, fast-spending chat warning
- Codex on 19 and 20: 3 findings, all fixed in da28805.

READY da28805 Runaway warning review fixes
- Grok on 19 and 20: 5 findings, all fixed in a5f70c3.

READY a5f70c3 Grok fixes for slices 19 and 20
- Merged canopy-night acaa711; one conflict in Settings.tsx (the lead fixed the same tablist heading), took the lead's version. npm test 174 pass, web 56 pass, all e2e specs 24 passed, axe clean on the 12 QoL surfaces.
- 02:59 integration check: merged canopy-night b9ad4c3 (lead merged qol up to the Grok fixes), no conflicts. npm test 174 pass, web 56 pass, all e2e specs 36 passed, axe clean on the 12 QoL surfaces.
- 03:31 integration check: merged canopy-night 1ca6b64, no conflicts. npm test 179 pass, web 57 pass, all e2e 38 of 39 in one full run; the one failure (dashboard.spec 'chart chunk that fails to load') passed 12 of 12 twice when the dashboard spec ran alone, so it is order or load dependent in the dash lane's spec, not a QoL regression. axe clean on the 12 QoL surfaces.
- 04:04 integration check: merged canopy-night b119fa7, no conflicts. npm test 179 pass, web 57 pass, all e2e specs 44 passed, axe clean on the 12 QoL surfaces.
- 04:36 integration check: merged canopy-night b879265, no conflicts. npm test 181 pass, web 57 pass, all e2e specs 47 passed, axe clean on the 12 QoL surfaces.
- 05:08 integration check: merged canopy-night f9786e7, no conflicts. npm test 185 pass, web 57 pass, all e2e specs 52 passed, axe clean on the 12 QoL surfaces.
- 05:41 integration check: merged canopy-night ad07965, no conflicts. npm test 188 pass, web 60 pass, all e2e specs 67 passed, axe clean on the 12 QoL surfaces.
- 06:14 final integration check: merged canopy-night 5e6de8e, no conflicts. npm test 190 pass, web 61 pass, all e2e specs 72 passed, axe clean on the 12 QoL surfaces.

## Lane summary, 06:30

All nine backlog items in this lane shipped, plus eleven more from the QoL backlog and the review panels. Everything below is merged into canopy-night by the lead up to b9ad4c3 and later merges; the last code commit is 5fdc634.

| Feature | Where | How to try it |
|---|---|---|
| Search inside every saved message, jump to the reply with the words highlighted | Ctrl+K, type 3 or more letters | "obsidian link" lands on the reply |
| Pin, star, rename and tag chats; Starred and tag filters; pinned first | chat ⋯ menu, chat header, left menu | Star a chat, open Starred |
| Select several chats, then star, pin, tag, mark read or archive them | Ctrl or Shift click, or x and Shift+x | bar at the bottom of the list |
| Desktop notifications (waiting, finished, agent returned), sound, quiet hours | Settings > Notifications | Send a test notification |
| Daily budget warning at 80% and 100%; fast-spending chat warning ($5 in 10 min) | Settings > Notifications | set a budget |
| Export: copy summary for a teammate, copy or download markdown | chat header share button, palette | Ctrl+K "copy summary" |
| Files changed in a chat, subagents included, as line diffs; Open in VS Code | chat header file button | open any chat that edited files |
| Saved prompts on /, @ file mentions from the chat's folder, drafts kept per chat, Up recalls your last message | composer and New chat box | type / or @ |
| Find in this chat | Ctrl+F in a chat | Enter steps through matches |
| Keyboard: j and k through chats, Ctrl or Alt+1 to 9 for tabs, Alt+Up and Down between your messages, ? sheet | anywhere | press ? |
| Unread dots, mark all read, copy a link to one reply | chat list, reply actions | |
| Reconnect banner that probes and reconnects; While you were away card after 5 minutes hidden | automatic | |
| First-run tour of three steps | ? sheet > Take the tour | |
| Header shows known usage only ("No usage saved" once) | chat header | |

Quality: every slice had Codex and Grok reviews (roughly 90 findings over the night, all fixed except the two noted above: budget day on a different machine, and links to chats older than the two-day state window). Four Haiku persona passes; lane items fixed, Home items handed to the lead. e2e/qol.spec.mjs has 9 checks including an axe WCAG 2.1 AA scan; axe is clean on 12 QoL surfaces. Shared-file fixes outside the lane: Escape handling in useShortcuts.ts, GlassOverlay keeps focus across re-renders, list drawer background.

Open for the lead and the morning:
1. A message link or search hit for a chat older than the two days the live state replays shows Chat not found (chatKnown in main.tsx).
2. Budget warning uses the browser's date and the server's costToday; they agree when a teammate runs their own Canopy.
3. The e2e scratch server shows real usage on Home because the dash lane's usage reader reads ~/.claude even when AGENT_WATCH_DATA points at scratch.
4. Incident at 01:43: a persona agent deleted %TEMP%/canopy-night; real state untouched; lesson added to lessons.md.
5. Not tested live: desktop notifications in a real (non-headless) browser and the fast-spending warning on a real spending chat. Both are covered by unit tests and stubbed headless checks only.

READY 1bdf754 Final: lane work through 5fdc634 plus merges of canopy-night up to 5e6de8e, all checks green

### Fresh session 1, 09:00 to 09:40: old chats from links and search, fast replay
- Found on start: da5acab (old chats open from search hits and message links, open item 1) committed but not logged, and an uncommitted reduceAll in shared/reduce.mjs. Merged canopy-night b7791d3 (timeline lanes), no conflicts.
- Built: `reduceAll` folds a list of events into one state copy (reduce cloned the whole state per event, so a replay was quadratic). Used by the server's startup replay, the web Replay checkpoints and qol/oldChats.ts. A ?chat= link to an older chat loads as soon as the stream's first state lands instead of after a 3 s timer. Chat header says "last active 4 days ago" past 48 hours.
- Measured: reduceAll and per-event reduce give identical JSON on all 32,458 real events (369 s vs 141 ms). Scratch server on a copy of today's 52 MB events listened in 1.0 s with 77 sessions; the lead logged 4 to 5 minutes for 8790. Old chat link opens in 0.6 to 1.5 s (was 3.3 to 3.7 s) at 1600, 1024, 768, 0 page errors; a missing chat shows Chat not found after 545 ms.
- Reviews: Codex 4 medium, Grok 3 high (overlapping): empty live state left a link on the skeleton, a missed lookup pulled you off the chat you picked next, the first of two quick old-chat picks won, chats over 20,000 events were cut. All fixed in d8bb153; new e2e test fails on the old main.tsx and passes on the fix. Not re-reviewed.
- Checks at d8bb153: root npm test 197 pass 0 fail; web unit 178 pass 0 fail; tsc clean; build OK; all e2e specs 83 passed (qol 11).
- For the lead: server/server.mjs startup now uses reduceAll (3 lines). After merging, a restart of 8790 should take seconds instead of minutes.
- Next session: Codex and Grok re-review of 644b195..d8bb153 if wanted; otherwise bug fixes from the newest Sentiment panel that fall in this lane.

READY d8bb153 Old chats open from search and links (da5acab), replay folds events into one state copy so server startup takes 1 s, review fixes for old-chat races

### Fresh session 2, 10:00: re-review of the old-chat work and a header fix (freeze on)
1. Merged canopy-night 0e52d76 (timeline lanes, board B18), no conflicts.
2. Codex and Grok re-review of b7791d3..d8bb153 (da5acab, 22b99b3, 644b195, d8bb153), which were not re-reviewed after their fixes; the lead restarts 8790 on 644b195, so the server replay change gets checked first.
3. Panel 5 medium in this lane: chat header facts run together without separators; add a dot between them.
4. Fix confirmed findings, full checks, e2e qol, screenshots at 1600, 1024, 768.
5. Commit, push, READY line.

### Fresh session 2 result, 10:45
- Merged canopy-night 0e52d76 as 95c131c, no conflicts.
- Re-review of b7791d3..d8bb153: Codex 3 medium, Grok 1 high and 2 medium (Grok confirmed reduceAll matches per-event reduce). All six confirmed in the code and fixed in deb7e81: an older-chat pick was dropped when any live event arrived (routeRef was replaced by the ?chat= effect; now a navGen count that only navigation changes); a missed ?chat= lookup answering after a newer pick sent you home (the effect now skips while another pick is pending); a resumed old chat lost its history to the live copy (the folded copy wins and catches up from its cursor); a server error read "Chat not found." (pages tried three times, then "Could not load this chat from the server." with Try again); deleted chats came back as message hits; loaded old chats were never freed (open tabs plus ten others kept).
- Panel 5 medium in this lane: chat header facts now have dot separators; a dot that would start a wrapped line is clipped. Screenshots at 1600, 1024, 768, dark and light: dots in the gaps, no overflow, 0 page errors; the Try again banner read on screen.
- Codex on deb7e81: 4 medium, all fixed in fc716ef (a repeat pick of the same chat opened nothing; every live event in any chat refetched every resumed old chat, since reduce clones every session; loads after navigation skipped the keep limit; transcript models and tokens from live subagents were dropped). Not re-reviewed after fc716ef; Grok not run on deb7e81 or fc716ef (its first review took 20 minutes).
- e2e/qol.spec.mjs has 14 tests; the 3 new ones, and the repeat-pick check, each failed on the code before its fix.
- Checks at fc716ef: root npm test 197 pass 0 fail; web unit 181 pass 0 fail; tsc clean; build OK; all e2e specs 87 passed.
- For the lead: merging this line needs a restart of 8790, since 644b195 changes the server's startup replay (3 lines in server/server.mjs).
- Next session: Grok on deb7e81..fc716ef if wanted; otherwise bug fixes from the newest Sentiment panel that fall in this lane.

READY fc716ef Old chat re-review fixes (picks survive live events and repeat picks, resumed old chats keep history, Try again on server errors, deleted chats out of hits, bounded memory), chat header dot separators; supersedes d8bb153

### Fresh session 3, 10:55: legibility at Josh's window (freeze on)
1. Merged canopy-night 971cfa3 (Josh 09:20: everything impossible to read; brighter text tokens, nothing under 12px) as 0104fcf, no conflicts.
2. Screenshot the QoL surfaces at 1712 x 1000 dark (Josh's real window): palette hits, shortcut sheet, files changed, export menu, find bar, slash and @ menus, notification settings, tag editor, bulk bar, reconnect banner, While you were away. Read each for legibility.
3. Fix faint, dimmed or cramped text found on screen (opacity on labels, text-3 on primary info, tight line height).
4. Grok on deb7e81..fc716ef (left open by session 2) plus this slice's diff; fix confirmed findings.
5. Full checks, e2e qol, commit, push, READY line.

### Fresh session 3 result, 11:50
- Merged canopy-night 971cfa3 as 0104fcf, no conflicts. The lead's sweep already took every QoL file to 12 px or more; grep finds no text under 12 px in the lane.
- Screenshots of 13 QoL surfaces at 1712 x 1000 dark, read on screen. Fixed in 1d79b1a: the palette was 560 px, so every hit was cut with "..." and nothing showed why a row matched. It is now 720 px, titles wrap to two lines, and a row whose title lacks the word shows the words around it in its prompt or task, with the word marked. Agent rows no longer match on their parent chat's first prompt. The shortcut sheet (meant to be 760 px) and the saved prompts dialog (640 px) were 560 px since they were built, because the unlayered `.nk-overlay` rule beat Tailwind width classes; widths now come from qol.css, and every sheet label fits on one line. Notification rows are no longer dimmed to 50% when desktop alerts are off. The find count has space from the box. The Files changed total no longer reads "+0 -0" when only Writes are listed.
- e2e: the shortcut sheet test now checks the sheet is over 760 px and the palette over 700 px (d701e48).
- Reviews: Codex 2 findings, Grok 4 (2 overlap with Codex). Fixed in f496251: snippet offsets stay on the original text (İ lowercases to two characters), the snippet starts at most 40 characters before the match, and a failed old-chat catch-up retries on the next live update. Not fixed: Grok's Back during an older-chat pick. Back moves navGen (main.tsx:220), so the newest action wins and the pick is dropped, as intended. Grok's first try hit the 600 s limit; the retry took 40 minutes in total. This round also covers the deb7e81..fc716ef review that session 2 left open.
- Checks at f496251: root npm test 197 pass 0 fail; web unit 182 pass 0 fail; tsc clean; build OK; e2e, all specs, 87 passed. Palette and sheet at 1712 dark, 1024 light, 768 dark: no overflow, 0 page errors.
- Shared files: none changed. Scratch %TEMP%/canopy-night/qol-s3 deleted; 8793 stopped by PID.
- Next session: bug fixes only. Run another legibility pass at 1712 x 1000 on the chat header icon buttons and the bulk bar, which have icons and no text labels.

READY f496251 Legibility at Josh's window: wider palette that shows why a row matched, shortcut sheet and saved prompts at their real widths, undimmed notification rows, review fixes (also closes Grok on deb7e81..fc716ef)

### Fresh session 4, 10:57: legibility of icon-only controls (freeze on)
1. canopy-night is still 971cfa3, already merged; nothing to merge.
2. Screenshot the chat header icon buttons, the bulk bar and other icon-only QoL controls at 1712 x 1000 dark; read each.
3. Give icon-only controls a visible word where there is room, tooltips and accessible names everywhere; keep 32 px targets.
4. Codex and Grok on the diff; fix confirmed findings.
5. Full checks, e2e qol, commit, push, READY line.

### Fresh session 4 result, 11:25
- canopy-night still 971cfa3; nothing new to merge.
- Read at 1712 x 1000 dark and light, 1280, 1024, 768. Fixed in 90aedc6: the chat header Files and Share buttons were bare icons (a page with a plus and an upload arrow); they now read "Files" and "Share", and fall back to the icon when the header is under 600 px (1280 with the Agents panel docked), names unchanged. The chat title wraps to two lines instead of "QOL Lane Night Sessi...". The bulk bar was five bare icons in one row; it is now "N selected" with a Clear button, then Star, Pin, Tag, Mark read and Archive with a word under each icon (Unstar and Unpin when every selected chat has it), 32 px targets. Rename, star and pin in the header stay icons with tooltips.
- Reviews: Codex (ran as gpt-6.1-sol) 2 findings, Grok 3 (1 overlaps). Fixed in ce82eaa: the action key changed with Star to Unstar, so focus dropped to the page; the bar clipped Archive at the 240 px list minimum (now fits, measured); e2e matched substrings and passed with hidden words. Not re-reviewed.
- e2e/qol.spec.mjs has 16 tests; the new one checks visible words, exact names and focus staying on Unstar.
- Checks at ce82eaa: root npm test 197 pass 0 fail; web unit 182 pass 0 fail; tsc clean; build OK; e2e all specs 88 passed. 0 page errors, no horizontal overflow at 768.
- Shared files: none. Scratch %TEMP%/canopy-night/qol-s4 deleted; 8793 stopped by PID. Note for the next session: the scratch server needs AGENT_WATCH_DATA pointed at qol-data/events, not qol-data, or it starts with no chats.
- Next session: bug fixes only. Composer icon buttons (save prompt bookmark, send) and the find bar arrows have no words; check them at 1712 on a Canopy-run chat.

READY ce82eaa Header Files and Share show their words, chat title wraps instead of cutting, bulk bar actions labeled, review fixes

### Fresh session 5, 11:40: composer and find bar icon controls, QoL surfaces after the lead's 11:14 layout (freeze on)
1. Merged canopy-night 8cff743 (lighter dark theme, center min 640, panel sheet under 1800 px, right-click menu) as 95fbdc4, no conflicts.
2. Screenshot at 1712 x 1000 dark on a chat: composer icon buttons (save prompt bookmark, send, stop), find bar arrows and close, header Files and Share, bulk bar in the new list width; read each.
3. Give icon-only composer and find controls a visible word or a clear tooltip and accessible name; 32 px targets; fix anything the new layout broke in QoL surfaces.
4. Codex and Grok on the diff; fix confirmed findings.
5. Full checks, e2e qol, commit, push, READY line.
