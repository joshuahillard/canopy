# Canopy night Sentiment panels

Gate: every reviewer 7 or more, average 8 or more, no high complaints, at least 8 of 10 positive, on two panels in a row with a slice merged between them, plus every item on Josh's pass list.

## Panel 1, 2026-11-02 01:40, build after slice 5 review fixes (canopy-night, live on 8790)

Screens: home, chat-tree, board, health, settings, setup at 1600, 1024, 768, color scheme dark and light (light requests render dark; the app has no light theme). Screenshots were in %TEMP%/canopy-night/lead/panel; a qol lane persona deleted most of %TEMP%/canopy-night at 01:44, so they are gone.

| Reviewer | Model | Score | Verdict |
|---|---|---|---|
| First-time teammate | Haiku 5.5 | 6 | mixed |
| Daily power user | Haiku 5.5 | 6 | mixed |
| Team lead, dashboards | Haiku 5.5 | 6 | mixed |
| Obsidian user | Haiku 5.5 | 4 | negative |
| Keyboard and screen reader | Haiku 5.5 | 4 | negative |
| Cost watcher | Haiku 5.5 | 4 | negative |
| Slow laptop | Haiku 5.5 | none | hit its 20-turn limit with no report |
| Principal designer | Grok 4.7 High | 5 | mixed |
| Material and HIG | Codex (gpt-6-astra) | 5 | negative |
| Anthropic product design | Fable 5.1 | 6 | mixed |

Average of the 9 scores: 5.1. Positive: 0 of 10. Result: FAIL.

High complaints, grouped (fix in the next lead slices):
1. No light theme (Grok, Codex, Fable). Slice 6.
2. Chat list rows overlap while the list reorders (Codex at health 1600 and chat-tree 1024; also seen by the lead in a chat-tree capture). Layout shift, pass list item 13.
3. Home at 1024 and 768: the headline wraps to 4 to 6 lines beside the toolbar, four metric cards stay on one row and truncate ("busier t...", "Hand..."), rail label clips to "Machine" (Grok, Codex, Fable, qol persona pass 3).
4. Chat with the Canopy panel at 768: the panel overlays the transcript and clips message text mid-word (Grok, Fable).
5. Accessibility: the skip link targets #main but no element has id main on Home or setup; 57 to 76 Tab stops before main content; setup has no main landmark; the tree panel aside exposes nothing to keyboard or screen reader at 1024 (keyboard persona).
6. Truncated chat titles in the list and Working tray (power user, teammate).
7. Home says "18 agents working" while the sidebar says "3 working" with no unit label (team lead).
8. Busiest folders lists a Work Vault folder from transcripts on this PC (team lead). Needs a folder exclude list; personal device rule.
9. Chat headers show "Tokens unavailable, Cost unavailable" on older chats; no runaway-cost signal on Home (cost watcher).
10. Palette search for "vault" shows no Notes group and no hint when no vault is linked; Board with no vault shows only an empty state (Obsidian user).
11. Tree panel has no visible legend or caption for a first-time user (teammate).

Pass list: not checked item by item in this panel. All 15 items stay unverified (FAIL until checked).

## Panel 2, 2026-11-02 02:45, build after slice 6a review fixes (canopy-night bdf19cc, live on 8790)

Screens: home, chat-tree (47-worker dash lane chat), board, health, settings, setup at 1600, 1024, 768, dark and light (light still renders dark). Screenshots in %TEMP%/canopy-night/lead3/panel (deleted at session end). Mechanical check on all 36: no horizontal overflow, exactly one main landmark, no page errors.

| Reviewer | Model | Score | Verdict |
|---|---|---|---|
| First-time teammate | Haiku 5.5 | 6 | mixed |
| Daily power user | Haiku 5.5 | 6 | mixed |
| Team lead, dashboards | Haiku 5.5 | 6 | mixed |
| Obsidian user | Haiku 5.5 | 5 | mixed |
| Keyboard and screen reader | Haiku 5.5 | 7 | mixed |
| Cost watcher | Haiku 5.5 | 4 | negative |
| Slow laptop | Haiku 5.5 | 3 | negative |
| Principal designer | Grok 4.7 High | 6 | mixed |
| Material and HIG | Codex (gpt-6-astra) | 6 | mixed |
| Anthropic product design | Fable 5.1 | 6 | mixed |

Average 5.5 (panel 1: 5.1). Positive 0 of 10. Result: FAIL.
Axe (keyboard persona, CDN axe 4.10.2 at 1280): 0 serious or critical on home, chat, board, health, settings, setup. Skip link reaches main.
Slow laptop (4x CPU, 150 ms, 200 KB/s): FCP 568 ms; networkidle Home 13.9 s, chat 26.3 s; only a "Loading..." splash until then, no skeleton; CLS Home 0.13, chat 0.51; heap 51 and 104 MB; 0 console errors.

High complaints, grouped (fix next):
1. No light theme (Grok, Codex, Fable). Slice 6b.
2. Tree: minimap covers worker labels at all widths; labels collide near the trunk at 1024 (Grok, Fable, Codex, teammate, power user, cost watcher). Pass list item 5.
3. Tree and chat header show "No usage recorded", "no token data", "Tokens unavailable" for most workers with three phrasings and no reason (cost watcher, Fable). Pass list item 6 needs tokens on every card.
4. Overlay sheets: at 1024 the Canopy sheet's scrim is faint, so clipped chat text shows beside it; the Settings sheet slices list titles at 1600 and stops short at 768 (Grok, Fable).
5. Slow load: bare splash for 14 to 26 s, CLS 0.51 on chat (slow laptop). Server takes about 2 minutes to listen after restart.
6. No per-chat cost in the chat list, so a runaway chat is invisible (cost watcher).
7. Palette search for "vault" shows no notes and no link hint; Settings Detected vaults has no Link action (Obsidian user).
8. Home numbers disagree: "No token data from yesterday" beside Sun Nov 1 busiest at 23.3M; Library Nook twice in Busiest folders (joshb and Josh path casing); Range "Mixed" undefined (team lead).
9. Segment fills and input borders about 1.2:1 against their background, below 3:1 (Codex).
10. Canopy panel at 1024 and 768 has no visible labeled opener; first-timers think the tree is gone (teammate, power user).

Pass list: not checked item by item. Items 5, 6 and 14 are visibly not met (minimap overlap, tokens missing on cards, no light theme). All 15 stay FAIL until checked.

## Panel 3, 2026-11-02 03:25, build after slice 6b review fixes (canopy-night 9385d9b, live on 8790)

Screens: home, chat (94-worker session 72ac59e7), board, settings, health at 1600, 1024, 768, dark and light (light theme is new in 6b). 30 lead screenshots in %TEMP%/canopy-night/lead4/shots (deleted at session end). Mechanical check on all 30: no horizontal overflow, exactly one main landmark, no page errors.

| Reviewer | Model | Score | Verdict |
|---|---|---|---|
| First-time teammate | Haiku 5.5 | 6 | mixed |
| Daily power user | Haiku 5.5 | 6 | mixed |
| Team lead, dashboards | Haiku 5.5 | 6 | mixed |
| Obsidian user | Haiku 5.5 | 5 | mixed |
| Keyboard and screen reader | Haiku 5.5 | 8 | positive |
| Cost watcher | Haiku 5.5 | 5 | mixed |
| Slow laptop | Haiku 5.5 | 6 | mixed |
| Principal designer | Grok 4.7 High | 6 | mixed |
| Material and HIG | Codex (gpt-6-astra) | 7 | mixed |
| Anthropic product design | Fable 5.1 | 7 | mixed |

Average 6.2 (panel 2: 5.5). Positive 1 of 10. Result: FAIL.
Axe (keyboard persona, wcag2a, 2aa, 21aa, 22aa at 1280): 0 serious or critical on home, chat, board, settings, health in dark and light. Keyboard: skip link first, visible focus, Canopy opener at 1024 opens the sheet, Escape returns focus.
Slow laptop (4x CPU, 150 ms, 200 KB/s): FCP Home 2.38 s, chat 2.43 s (panel 2: bare splash 14 to 26 s); CLS Home 0.141, chat 0.023 (panel 2: 0.13 and 0.51); heap 65 MB; 0 console errors. Cost watcher: 93 of 94 tree cards show tokens (the one left is still running with no model).

High complaints, grouped (fix next):
1. Chat at 1024: the Canopy sheet covers the transcript and clips it mid-word; at 768 it hides the transcript and tab strip (Grok, Fable, power user, Obsidian user). Proposal: below the docked breakpoint the panel starts closed and the labeled Canopy button opens it; the sheet keeps a chat title and close control.
2. Truncation: tab title "Handoff for Mon...", chat list paths "agent-watch/cano...", the code block command cut at "Read C:\Users\Josh" with no scroll, Health paths split mid-word at 1024 (Grok).
3. Tree: branch names cross the trunk at 1024 (Grok); at 768 the bottom labels sit under the Key strip and playback bar (teammate, power user, cost watcher); several workers read "Foreman builder" with no task name (teammate, cost watcher).
4. Home: headline says 5 agents in 4 chats while the sidebar says "3 working" (team lead). Name what each count counts.
5. Board and Health keep the chat tab strip and the last chat's Canopy panel beside "No vault linked" (team lead, Codex, Fable). Settings Detected vaults still has no Link action; palette "vault" shows no notes (Obsidian user, also panel 2).
6. "Edit dashboard" button border 1.35:1 light and 1.27:1 dark, below 3:1 (Codex).

Medium, worth folding in: chat header says "Nothing running" while the API lists 9 workers working with no end (cost watcher); Home CLS 0.141 throttled; the Canopy leaf mark collapses to a dot in some captures (Fable); Theme hint "System follows your OS" shows while Light is selected; Home 768 stat tiles leave voids and cut the Streak line; Settings segmented controls about 24 px tall.

Pass list: not checked item by item this panel. Item 5 evidence: the tree worker's bounding-box script found 0 label-label, label-minimap and outside-tile overlaps at 1600, 1024, 768 on the 94-worker session (labels under the Key strip at 768 are scroll clipping, not yet counted by that script). Item 6: 93 of 94 cards show model and tokens. Item 14: light and dark both on Library Nook tokens. All 15 stay FAIL until each is checked with evidence.

## Panel 4, 2026-11-02 04:05, build after slice 6c review fixes (canopy-night b119fa7, live on 8790)

Screens: home, chat (94-worker session 72ac59e7), board, health, settings at 1600, 1024, 768, dark and light. 30 lead screenshots in %TEMP%/canopy-night/lead5/shots (deleted at session end). Mechanical check on all 30: no horizontal overflow, exactly one main landmark, no page errors. Lead also captured the open Canopy sheet at 768 and 1024: it fits the viewport (768 sheet x57 to 769, 1024 sheet x625 to 1025) with Follow, zoom and close visible.

| Reviewer | Model | Score | Verdict |
|---|---|---|---|
| First-time teammate | Haiku 5.5 | 6 | mixed |
| Daily power user | Haiku 5.5 | 6 | mixed |
| Team lead, dashboards | Haiku 5.5 | 6 | mixed |
| Obsidian user | Haiku 5.5 | 5 | mixed |
| Keyboard and screen reader | Haiku 5.5 | 6 | mixed |
| Cost watcher | Haiku 5.5 | 6 | mixed |
| Slow laptop | Haiku 5.5 | 5 | mixed |
| Principal designer | Grok 4.7 High | 6 | mixed |
| Material and HIG | Codex (gpt-6-astra) | 7 | mixed |
| Anthropic product design | Fable 5.1 | 7 | mixed |

Average 6.0 (panel 3: 6.2). Positive 0 of 10. Result: FAIL.
Axe (keyboard persona, wcag2a, 2aa, 21aa, 22aa): 0 serious or critical on home, board, health, settings at 1280 and 1024 both themes and chat at 1280; chat at 1024 light reported 1 serious color-contrast (14 nodes), not confirmed. Keyboard: Canopy sheet at 1024 takes focus, Tab stays inside, Escape returns focus to the button.
Slow laptop (4x CPU, 150 ms, 200 KB/s): FCP Home 2.61 s, chat 2.49 s; CLS Home 0.012 (panel 3: 0.141), chat 0.018; heap 48 and 43 MB; 0 console errors. Cost watcher: 13 of 14 visible cards show tokens.
Not reproduced by the lead: power user's "tree sheet runs off the right edge at 768 and 1024" (see the sheet captures above).

High complaints, grouped (fix next):
1. The handoff command code block reads "Read C:\Users\josh" at the card edge with no visible scroll cue (Grok, Fable). It scrolls; it needs a visible cue or wrap.
2. Vault state disagrees: Settings says "No vault linked" while Board lists Library Nook with an "Open in Obsidian" badge and still leads with "Link an Obsidian vault"; palette "vault" finds no notes and offers no link action (Obsidian user, Grok). Board lane B8 palette card search is not merged yet.
3. Controls under 32 px (shared buttons 24, dashboard segments 22, Canopy opener 28) and the Home selected segment fill at 1.07:1 against its track (Codex; web/src/dashboard/dashCss.ts:108 to 109 is the dash lane's file).
4. The tree exposes no role tree or treeitem to assistive tech (keyboard persona).
5. Throttled chat: transcript still skeleton at 5 s, and the panel says "No workers in this chat" before data loads (slow laptop).
6. Tree labels for long task names end in an ellipsis on two lines (Fable, Grok); pass list item 5 says a worker name is never truncated.
7. Sidebar working tray preview "Commit fixes and recapt..." truncates (Fable).

Medium, worth folding in: Home raw ids "days30" and "claude-haiku-4-5-20251001" in Range 30 days (team lead); headline agent count moves between loads while chats stay 2 (team lead); Settings has no skip link and its first Tab stop is an unnamed button (keyboard); 768 nav rail has no visible names (Fable); code chip splits "codex exec" across lines (Grok); Health event counts lack thousands separators (Fable).

Pass list: not checked item by item this panel. All 15 stay FAIL until each is checked with evidence.

## Panel 5, 2026-11-02 05:05, release build (canopy-night f9786e7 plus the e2e spec, live on 8790)

Screens: home, chat (94-worker session 72ac59e7), board, settings, health at 1600, 1024, 768, dark and light. 30 lead screenshots: no horizontal overflow, one main, 0 page errors on all 30. Panel ran at the same time as the release test workers, so the machine was loaded.

| Reviewer | Model | Score | Verdict |
|---|---|---|---|
| First-time teammate | Haiku 5.5 | 6 | mixed |
| Daily power user | Haiku 5.5 | 7 | positive |
| Team lead, dashboards | Haiku 5.5 | 7 | mixed |
| Obsidian user | Haiku 5.5 | 5 | mixed |
| Keyboard and screen reader | Haiku 5.5 | 7 | positive |
| Cost watcher | Haiku 5.5 | 6 | mixed |
| Slow laptop | Haiku 5.5 | 5 | mixed |
| Principal designer | Grok 4.7 High | 7 | mixed |
| Material and HIG | Codex (gpt-6-astra) | 7 | mixed |
| Anthropic product design | Fable 5.1 | 7 | mixed |

Average 6.4 (panel 4: 6.0). Positive 2 of 10. Result: FAIL.

High complaints, grouped (fix next):
1. Chat loads slowly or sticks on skeletons: 94-worker chat still skeleton at 1.2 to 5 s at 1024 and throttled (teammate, Obsidian, cost watcher, slow laptop; power user and team lead saw it at medium). Throttled chat FCP 5.9 s in one persona run, 2.5 s in the release worker run.
2. Tree hidden below 1600 with only a small Canopy button and no hint (Fable, teammate, Grok medium).
3. Chat titles clamp mid-word after two lines ("Read NIGHT-LANE-...") and the working glyph renders as a stray dot or comma before Working and tray titles (Grok, Fable).
4. 1024 and 768 nav rail has no visible words (Grok).
5. Cost: 94-worker tree header and some cards say "Usage not reported"; GPT models show $0.00 instead of "price unknown" (cost watcher).
6. Board shows only the link prompt on Josh's config (Obsidian user): expected, the vault is unlinked on purpose.

Medium, worth folding in: three personas saw some loads with "All chats 1" and both machines Offline (state before the first snapshot, cause not found); code block command still hidden past "C:\Users\j"; chat header facts without separators; Health prints raw hook names; segmented targets 26 px inside a 32 px track, accent swatches and tree zoom 28 px; 10 px calendar labels; unnamed fourth focus stop on chat; palette `#palette-list` aria-required-children (critical in axe, both themes).

## Release tests, 2026-11-02 04:58 to 05:26 (canopy-night 0b0c5f0)

| Suite | Result | Counts | Evidence |
|---|---|---|---|
| Root unit (npm test) | PASS | 185 pass, 0 fail | lead run 04:58 |
| Web unit (web/src and subfolders) | PASS | 160 pass, 0 fail | lead run 04:58 |
| tools and tailer Python | PASS | 13 and 11 OK | lead run 04:58 |
| tsc --noEmit, build | PASS | clean, built | lead run 04:58 |
| e2e (board, dashboard, qol, canopy) | PASS | 65 pass, 0 fail | lead run 05:25; canopy.spec.mjs 13 new, passed twice in a row in the worker with retries off |
| Fresh teammate install | FAIL | setup and every screen worked, no page errors | README says npm ci at root (no root lockfile); README omits AGENT_WATCH_SESSIONS; Home reads this PC's real ~/.claude transcripts and hooks URL under a scratch config; setup prefills the OS user and computer name (detected, not hard-coded); no STREAM-PC hits; New chat route not found by the worker |
| Axe (6 routes, 1600 and 1024, both themes, plus palette, shortcut sheet, Canopy sheet) | FAIL | 0 serious or critical except 1 critical on the open palette in both themes | aria-required-children on #palette-list |
| Performance | PASS with notes | throttled FCP Home 2.40 s, chat 2.48 s; LCP 3.62 and 3.38 s; CLS 0.008 and 0.009; tree 61.8 fps, 0 frames over 25 ms; 0 console errors | idle 10 min: heap 92 to 101 MB, CPU 20.5 percent while other tests loaded the machine (not a clean idle number) |
| Sentiment panel 5 | FAIL | average 6.4, 2 of 10 positive | table above |

## Pass list, 2026-11-02 05:15 (Opus checker, evidence in %TEMP%/canopy-night/evidence-0505/passlist)

1 PASS: Desktop and Start Menu Canopy.lnk open Edge --app=localhost:8790 with its own profile; MonoCode untouched.
2 FAIL: Home at 1600 scrolls (1599 px content in 900 px); a load during startup said "No agents working" with both PCs offline.
3 FAIL: the Canopy wordmark is not a button, and a Home nav entry remains.
4 FAIL: two New chat buttons on the top row; a disabled "Link a vault" button in the chat header does nothing.
5 PASS: e2e/canopy.spec.mjs checks label boxes at 1600, 1024, 768 on the 94-worker session: no overlaps, inside the canvas, no cut names.
6 FAIL: "Main chat" and "Model and permission pickers" cards show "Usage not reported"; Codex and Cursor cards show no tokens.
7 FAIL: a Codex card in chat a2e63df9 reads "Codex", not a GPT model, because its prompt had no Model line (treeModel.ts:82).
8 FAIL: no lines between ordinary messages, but the "Continued automatically" marker (Chat.tsx:657) draws a line.
9 FAIL: working session e42bf6a9 with no prompt yet lists as "New session" (isListed keeps working sessions).
10 PASS: e2e archive and unarchive survive two server restarts (archive of a hook-only chat is stored in the browser, not the server).
11 FAIL: folders work; the list shows the first prompt clamped to two lines, not a one-line synopsis.
12 FAIL: bloom runs and both stop under reduced motion, but leaves stop after about 21 s while the chat still works (20 s timer in LeafDrift.tsx).
13 FAIL: tree 61.8 fps with 0 frames over 25 ms passes, but CLS is 0.008 to 0.036, not 0 (release performance run).
14 FAIL: tokens match NOOK-BRIEF, but no Library Nook screenshot was found for the side-by-side, so unverified.
15 FAIL: models listed (Claude 4, Codex 8, Cursor 24, Grok 4) but detection shows "probe timed out" on both PCs.

Pass list: 3 of 15 PASS (1, 5, 10). Gate not passed.

## Pass list re-check, 2026-11-02 06:10 (lead session 9, canopy-night 08cbced, evidence in %TEMP%/canopy-night/lead9/shots)

Fresh headless profiles against localhost:8790, 1600, 1024, 768, dark and light, 0 page errors.
2 PASS: at 1600 by 900 the Home pane does not scroll (only the chat list does); top line "3 agents in 2 chats on MAIN-PC. Nothing is waiting on you." Overview is now four tiles; a stored old eight-tile Overview loads as the new one. Not re-checked: the startup load that once read "No agents working" with both PCs offline.
3 PASS: no Home row at any width; the Canopy wordmark is the Home button (aria-current page on Home), and the compact rail has a Canopy mark in the Home slot.
4 FAIL: one New chat button at all six captures, but the disabled "Link a vault" button in the chat header stays until board B13 (7a2d8c6, not READY at 06:10) merges.
8 PASS: working chat at 1600 dark and light: 0 hr, 0 bordered message rows, 0 full-width rule elements; "Continued automatically" renders as text with no line (Chat.tsx).
9 PASS: no prompt-less session without tool activity in the list. A "New session" row (board/night-board, no prompt, has tool calls) still lists by the rule agreed in lead session 8.
12 PASS: leaves on a working chat counted 5 at every 5 s sample over 30 s in both themes; 0 under reduced motion. The wordmark blooms while chats work; CanopyMark stops its loop under reduced motion.
Also fixed: command rows read "Ran Ran npx tsc" (server summary plus the label prefix); now "Ran npx tsc".

Pass list: 8 of 15 PASS (1, 2, 3, 5, 8, 9, 10, 12). Gate not passed.

## Pass list re-check, 2026-11-02 06:56 (lead session 10, canopy-night 475df1b, evidence in %TEMP%/canopy-night/lead10/shots)

Fresh headless profiles against localhost:8790, 1600, 1024, 768, dark and light, 0 page errors.
4 PASS: board B13 merged, so the chat header has no disabled "Link a vault" button at any capture; the tab strip New chat now shows only when the chat list column is closed, so every chat capture has exactly one visible New chat. Not changed: Home or Board with the list closed has no New chat button (Ctrl+T still works in the app window); this was true before this session.
7 FAIL: Codex cards with no Model line now show the model from the codex exec header in the wrapper transcript (chat 95a23914 "Codex wrapper smoke test" reads GPT-6.1 Sol; 2 of 3 such workers carry it, the third reads "Codex GPT"). A Cursor card with no Model line still reads "Cursor", not Grok or Composer.
11 FAIL: every titled row is one line (37 titles, 0 over 36 characters; the 40-character title was written again as "Canopy night session run"); titles that failed once now retry after 10 minutes. Rows for chats with no prompt still read "New session" (five Haiku rows in Library Nook at 06:55), which is not a synopsis.

Pass list: 9 of 15 PASS (1, 2, 3, 4, 5, 8, 9, 10, 12). Gate not passed.

## Pass list re-check, 2026-11-02 07:50 (lead session 11, canopy-night 5ffd12a, evidence in %TEMP%/canopy-night/lead11/shots)

Fresh headless profiles against localhost:8790, 1600, 1024, 768, dark and light, 0 page errors.
7 PASS: all 7 Cursor wrapper cards with no Model line now carry the model from the wrapper's own cursor-agent --model flag (2 Composer 2.5 Fast, 5 Grok 4.7 High). Chat 95a23914 at all six captures: the Cursor card reads "Composer 2.5 Fast", the Codex card "GPT-6.1 Sol". Codex cards: 2 of 3 read their GPT model from the codex exec header; the third (session a2e63df9) has no transcript left on disk, only its meta.json, so it reads "Codex GPT". No two engines share a label.
11 PASS: no chat row reads "New session" at any capture. Prompt-less chats are named by their first Bash, PowerShell or Agent step or the first sentence of their first reply ("Daily brief written", "Usage is rising fast: 593.5M tokens", "List masked findings from scan"), one line each. The STREAM-PC hook round-trip test session (six blank messages) now counts as empty and is hidden (item 9 rule).

Pass list: 11 of 15 PASS (1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12). Not re-checked: 6, 13, 14, 15. Gate not passed.

## Fresh teammate install re-run, lead session 15 (2026-11-02 09:25)

| Suite | Result | Counts | Evidence |
|---|---|---|---|
| Fresh teammate install | PASS with notes | 16 screen loads (setup, Home, Health, Board, Settings, New chat at 1600, 1024, 768), 0 overflow, 1 main each, 0 page errors | Clone of canopy-night 0e52d76 in %TEMP%/canopy-night/lead15/fresh; README "Run it by hand" steps (`cd web && npm ci && npm run build`, then the scratch env recipe with PORT 8796). Setup finished as user Sam with machine label Desktop: config written to the scratch path only, hooks checked in the scratch settings.json, Home shows $0.00 and "No agent history" (no real transcripts read). The only MAIN-PC and joshb text is this PC's own computer name, the scratch paths and the vaults found on disk. Scratch deleted after. |

Notes: `install.ps1` itself was not run, because it registers the real scheduled tasks and hooks on this PC. Headless browsers skip setup unless `?setup=1` (main.tsx, by design). Home's empty state named CLAUDE_PROJECTS and CODEX_SESSIONS while the README names CLAUDE_CONFIG_DIR and CODEX_HOME; it now names the README's pair (both pairs work, server/homes.mjs).
