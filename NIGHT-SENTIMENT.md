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
