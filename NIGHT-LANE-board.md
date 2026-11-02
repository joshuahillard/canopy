# Night lane: Kanban board and Obsidian link

You are one of four parallel Canopy night sessions. Read ../../agent-watch/CANOPY-NIGHT.md (in this worktree it is ./CANOPY-NIGHT.md) for the goal, workers, review rules and quality bar. Everything there applies, with these lane rules on top.

## Your lane
Slices 2 and 3 of CANOPY-NIGHT.md: the Kanban board stored as Obsidian Kanban markdown in the linked vault, and the Obsidian link (vault picker in Settings, save chat to note, obsidian:// links, notes that mention a chat, vault search in the palette). Then QoL items that belong to boards and notes.

## Files you own
web/src/board/*, web/src/vault/*, server/vault.mjs, server/board.mjs and their tests, a Board entry in the sidebar nav.
Add new files freely inside your area. For shared files (server/server.mjs, web/src/main.tsx, web/src/Sidebar.tsx, web/tailwind.css) make the smallest change possible: one import and one registration line, or a clearly fenced CSS block headed with your lane name. The lead session resolves merge conflicts.

## Branch and merge
- You are on branch night-board in worktree /c/Users/joshb/Documents/Personal/agent-watch-lanes/board. Commit here, push with git push -u origin night-board. Never commit to canopy-night, canopy-v1 or main. Never force-push.
- At the start of each slice, run git merge canopy-night to pick up the lead's work; fix conflicts in your own files.
- After each finished, reviewed slice, append a line "READY <commit> <one-line summary>" to the Lane log below and push. The lead merges READY commits into canopy-night and deploys to localhost:8790.

## Your own test server
Never restart or touch the live server on port 8790. Build with cd web && npm run build, then run your own server from this worktree:
PORT=8791 AGENT_WATCH_DATA=%TEMP%/canopy-night/board-data node server/server.mjs
Before the first run, copy %LOCALAPPDATA%/AgentWatch/events into %TEMP%/canopy-night/board-data so you never write to real state. Stop your server by the PID on port 8791 only. Screenshot at http://localhost:8791.

## Lane log

### Slice B1 plan (00:05)
1. Server: server/board.mjs parses and writes Obsidian Kanban markdown (round-trip safe, CRLF and BOM kept); server/vault.mjs holds vault config, Obsidian vault detection, search, mentions, note writes. One registration line in server.mjs.
2. Board page (web/src/board): lists every Kanban board in the vault, columns from the file, drag and drop with keyboard, filters by machine, model, folder, cards link chats, agents and notes, add card from a chat or dispatch.
3. Vault (web/src/vault): Settings section with detected vaults, save chat summary to a note, notes that mention a chat, [[wiki links]] and vault paths as obsidian:// links, vault search in the palette.
4. Integration: Board nav entry in Sidebar, page in main.tsx, header buttons in Chat.tsx, all as small fenced edits.
5. Verify on port 8791 with a scratch vault, screenshots at 1600, 1024, 768, then Grok and Codex review.

## Session mode (added 23:55, Josh)
A supervisor now runs this lane as a chain of fresh sessions, one slice each, so context stays small. If you are the old /loop session: finish and commit your current slice, push, add the READY line, then create the empty file .night-ready-board in this worktree root and stop scheduling wakeups; the supervisor retires you. If you are a fresh session: do exactly one slice, keep subagents in the foreground, and leave the Lane log good enough for the next session. The time limit is gone: keep going until the main repo has NIGHT-GATE-PASSED (see Sentiment gate in CANOPY-NIGHT.md). Hold every screen to the Major corp bar in CANOPY-NIGHT.md. Read CANOPY-NIGHT.md from the main repo at /c/Users/joshb/Documents/Personal/agent-watch/CANOPY-NIGHT.md, since your worktree copy is older.

## Freeze (added 23:56, Josh)
Feature freeze at 04:15: after that only bug fixes and tests for your features, with READY lines. Add Playwright end-to-end tests for every feature you built under e2e/board.spec.* in your branch so the lead can run them. See Release testing before 06:00 in the main CANOPY-NIGHT.md.

### Slice B1 result (00:20)
Shipped: Board page (sidebar Board entry, ?view=board) reading and writing Obsidian Kanban plugin markdown in the linked vault, lists every Kanban file in the vault, pointer and keyboard moves, Move to list and Move left/right menus, filters by machine, model, folder, From chat picker for chats and dispatches, chat header button adds a chat to the default board. Obsidian link: Settings > Obsidian vault (detects vaults from obsidian.json), Save to vault note from the chat header, Notes chip for notes that mention the chat, [[wiki links]] and vault paths open as obsidian://open links, vault notes in the command palette.
Server: server/board.mjs, server/vault.mjs, one registration line in server.mjs; config in <data>/../vault.json.
Verified: root npm test 133 pass; web node --test 48 pass; tsc clean; build ok; e2e/board.spec.mjs 7 pass (run: web/node_modules/.bin/playwright test e2e/board.spec.mjs --workers=1 after the web build). Screenshots at 1600, 1024, 768 on port 8791 against a scratch vault looked right. Round trip on read-only copies of the 7 Library Nook boards kept every list and card.
Reviews: Codex Astra 11 findings, Grok 4.7 8 findings; all fixed except the open items below.
Open items for the next session: (1) on a 409 with a pending local edit the board keeps the local edit and overwrites a simultaneous Obsidian change; rebase edits onto the server copy instead. (2) Escape is swallowed by the app shortcut hook (web/src/useShortcuts.ts); the board works around it in web/src/board/useEscape.ts, the lead may want to fix the hook. (3) Light theme: board and vault CSS use tokens only, not checked in a light theme because the app has none yet. (4) Persona complainers not run on the board and vault screens yet.
READY 51b2f96 Kanban board in Obsidian Kanban markdown, Obsidian vault link, save chat to note, palette vault search, e2e/board.spec.mjs

### Slice B2 plan (00:25)
1. Conflict merge: web/src/board/merge.ts three-way merges local edits onto the Obsidian copy on a 409 (fixes B1 open item 1); unit tests.
2. Obsidian Kanban card metadata: #tags and @{date} due dates parsed in cardText.ts, shown as chips (overdue, today), tag filter on the board.
3. Persona complainers (4 Haiku personas) on the board and vault screens at port 8791, fix the high ones.
4. Verify: tests, tsc, build, e2e/board.spec.mjs extended, screenshots at 1600, 1024, 768.
5. Grok and Codex Astra review the slice diff; fix confirmed findings; READY line.

### Slice B2 result (01:10)
Shipped: three-way merge on save conflict (web/src/board/merge.ts, Board.tsx keeps a base that shares local ids; Obsidian edits and local edits both survive, clashes are skipped and counted in the notice). Obsidian Kanban #tags and @{date} due dates as chips (Overdue, Today, soon), tag chip click and a Tag menu filter the board. Escape cancels a keyboard move. Mark done and Delete buttons are named per card.
Verified: root npm test 133 pass; web unit tests 74 pass; tsc clean; build ok; e2e/board.spec.mjs 10 pass (new: tags and tag filter, Escape cancels a move, a save after an Obsidian edit merges both). Screenshots at 1600, 1024, 768 on port 8791 with a scratch vault looked right.
Personas (Haiku, run on the B1 build): Obsidian user 5 mixed, keyboard and screen reader 4 negative, first-time teammate 5 mixed, principal designer 6 mixed. Fixed: raw tag syntax in titles, Escape not cancelling a grabbed card, duplicate Delete card and Mark done names.
Reviews: Grok 4.7 4 findings, Codex Astra 4 findings (both found the merge base id mismatch, high). All fixed except Grok's duplicate list titles plus an Obsidian rename pairing the wrong list (medium, open).
Open items for the next session: (1) 72 Tab stops before the board; the app needs a skip link in the shell (lead's file). (2) Columns past the right edge have no scroll cue at 1600 and 768. (3) Duplicate list title pairing in merge.ts. (4) Light theme not checked, app has none yet. (5) Persona complainers not yet rerun on the B2 build or on Settings vault and chat header in depth.
READY d7b0257 Board merges Obsidian edits on save conflict, tags and due dates with tag filter, Escape cancels moves, per-card button names, e2e/board.spec.mjs 10 tests

### Slice B3 plan (00:45)
1. Card detail drawer (Linear style): click or Enter opens a side panel to edit title, description, tags, due date, list and done; linked chats, agents and notes listed with open actions; raw markdown toggle. Pure setters in cardText.ts keep Obsidian Kanban text round-trip safe.
2. Archive in Obsidian Kanban format: Archive card and Archive done cards write to the `***` / `## Archive` section; an Archived panel restores cards. merge.ts carries archive edits through a save conflict.
3. merge.ts: duplicate list titles pair correctly after an Obsidian rename (B2 open item 3). Columns get an edge scroll cue (B2 open item 2).
4. Verify: tests, tsc, build, e2e/board.spec.mjs extended, screenshots at 1600, 1024, 768 on port 8791.
5. Grok and Codex Astra review the slice diff; fix confirmed findings; READY line.

### Slice B3 result (01:16)
Shipped: Linear style card detail drawer (web/src/board/CardDetail.tsx): click or Enter on a card opens it; edit title, raw description, tags, due date, list, done; linked chats, agents and notes with Open; Markdown toggle; Archive and Delete; drafts save on every close except Escape in a field. Archive in Obsidian Kanban format (archive.ts, ArchivePanel.tsx): Archive on a card, Archive done cards in the list menu, Archived (N) panel restores to a chosen list. Column scroll cue: edge fades plus left and right buttons at the end of the filter row. Board header actions wrap under the title at narrow widths. merge.ts carries archive edits through a save conflict and pairs duplicate list titles by shared cards, then order (B2 open item 3 closed). Card text setters keep every link, tag and date token.
Verified: root npm test 147 pass; web unit tests 119 pass; tsc clean; build ok; e2e/board.spec.mjs 13 pass (new: drawer edits title, tag and due date and returns focus; description keeps tokens and a backdrop click saves; archive done cards writes the archive section and restore brings a card back). Screenshots at 1600, 1024, 768 on port 8791 with a scratch vault looked right (drawer at 1024 and 768, archive panel at 1600, scroll cue). Scratch deleted.
Reviews: Grok 4.7 7 findings, Codex Astra 6 findings (both: description blur stripped links and tags, title rename dropped plain markdown links, archive merge duplicated or resurrected items, duplicate list pairing after an insert). All fixed; also contentKey now counts the archive, archive dialog takes focus, stale click timer cleared, hidden scroll buttons not rendered.
Open items for the next session: (1) Persona complainers due this slice by the every-second-slice rule and not run; run them on the board drawer, archive panel, Settings vault and chat header. (2) Light theme: setting data-theme=light did not change the board, so the app has no light theme to check yet. (3) Skip link in the shell is still the lead's (72 Tab stops). (4) Serializer writes extra blank lines after **Complete** on an empty complete list (cosmetic; not yet opened in Obsidian to confirm). (5) Drawer date input is the native control; a custom picker would match the Major corp bar better.
READY 507e929 Card detail drawer, archive in Obsidian Kanban format with restore, column scroll cue, merge keeps archive edits and pairs duplicate lists, e2e/board.spec.mjs 13 tests

### Slice B4 plan (01:20)
1. Merge canopy-night (lead slice 5: setup, Health, machines from config) into night-board; checks pass on the merged tree.
2. Persona complainers (Haiku, 5 personas: Obsidian user, keyboard and screen reader user, first-time teammate, Linear power user, principal designer) on the board, card drawer, archive panel, Settings vault and chat header at port 8791 with a scratch vault (B3 open item 1).
3. Fix every high complaint and the empty **Complete** blank-line serializer issue (B3 open item 4), checked against Obsidian Kanban's own output format.
4. Verify: root and web unit tests, tsc, build, e2e/board.spec.mjs, screenshots at 1600, 1024, 768.
5. Grok and Codex Astra review the slice diff; fix confirmed findings; READY line.

### Slice B4 result (01:58)
Shipped: link-only cards (a lone [[note|alias]], chat or agent link, as in every Library Nook board) now show their label in the drawer title and the Archived panel instead of "Untitled card", and renaming one relabels its link. Archive shows an "Archived N cards. Undo" toast. Board lists keep valid list semantics when empty or while editing (role=list on an inner .bd-list). Scroll buttons sit on the column edges. Machine, Model and Folder filters hide when the board has no linked chats. Board button reads "Archived cards (N)" to differ from the sidebar chat archive. Shared nk-btn-danger is darker (white text was about 3.3:1). server/board.mjs writes lists in the Obsidian Kanban plugin's own laneToMd spacing (checked against src/parsers/formats/list.ts on GitHub), which closes B3 open item 4.
Verified: root npm test 160 pass 0 fail; web unit tests 130 pass 0 fail; tsc clean; build ok; e2e/board.spec.mjs 15 pass (new: Undo after archive, link-only card shows and renames through its label). Screenshots on port 8791 against a scratch vault holding copies of Library Nook boards: board at 1600, 1024, 768; drawer at all three; Undo toast and Archived panel at 1024. All looked right.
Personas (Haiku, on the B3 build): Obsidian user 5 mixed, keyboard and screen reader 5 mixed, first-time teammate 5 mixed, Linear power user 5 mixed, principal designer hit its turn limit with no report. Fixed every high complaint in board files. Card moves the personas reported as unexplained were other personas acting on the same scratch vault at the same time.
Reviews: Grok 4.7 FAIL 3 findings, Codex Astra FAIL 2 findings. Both found that Undo could write a stale snapshot (Obsidian reload or 409 merge) or another board's snapshot; fixed in b9f8828. Grok's other two are open below.
Open items for the next session: (1) For the lead: below about 1366 px the Canopy panel overlays the chat and hides every chat header button (Save to vault, Add to board, star, pin). The e2e chat header test now runs at 1600 px because of it. (2) For the lead: axe critical on the chat tab bar (.aw-tabbar-inner) and the Settings rail (.st-rail h2), plus .font-mono chat list text at 4.37:1; these are shell files. (3) The Undo button sits after the board in Tab order and hides after 8 s, so a keyboard user may not reach it (Grok, low). (4) A scroll button can cover the title or menu of the clipped edge column under it (Grok, medium). (5) Light theme still not checked; the app has none yet. (6) Persona complainers should rerun on this build, including the principal designer.
READY b9f8828 Link-only cards named by their link in drawer and archive, archive Undo, list semantics, edge scroll buttons, empty filters hidden, Obsidian Kanban list spacing, e2e/board.spec.mjs 15 tests

### Slice B5 plan (02:00)
1. Merge canopy-night (lead slice 5 review fixes) into night-board; checks pass on the merged tree.
2. Linear style board keys: arrow keys move focus between cards and lists, Home and End jump in a list, C adds a card to the focused list, Mod+Z undoes the last archive. C and Mod+Z are scoped bindings in shortcuts.ts so they show in the shortcut sheet and Settings. Pure focus logic in web/src/board/nav.ts with unit tests.
3. Undo toast (B4 open item 3): stays while hovered or focused, names Ctrl+Z, and the announcement says it. Scroll buttons (B4 open item 4) sit at the vertical middle inside the edge fade so they never cover a list title or menu.
4. Verify: root and web unit tests, tsc, build, e2e/board.spec.mjs extended, screenshots at 1600, 1024, 768; keyboard and principal designer personas on port 8791 (B4 open item 6).
5. Grok and Codex Astra review the slice diff; fix confirmed findings; READY line.

### Slice B5 result (02:40)
Shipped: Linear style board keys. On a focused card, arrow keys, Home and End move focus between cards and lists (web/src/board/nav.ts, skips empty lists, keeps the row). C opens the add field in the list holding focus, else the first list; Escape hands focus back. Ctrl+Z undoes the last archive or delete. C and Ctrl+Z are scoped bindings (board.addCard, board.undo in web/src/shortcuts.ts, scope .bd-page, notInText) so the ? sheet and Settings list them; the sheet also lists the board arrow keys. Delete (card button, Delete key, drawer) is now undoable like archive. The undo toast portals to document.body (a dialog makes #root inert), stays while hovered or focused (B4 open item 3 closed), and shows the bound key beside Undo with matching aria-keyshortcuts. Board keys do nothing while a menu or listbox is open or a card is grabbed. Edge scroll buttons sit on a solid 44 px part of the edge fade, which masks the clipped list under them (B4 open item 4 closed).
Verified: root npm test 167 pass 0 fail; web unit tests 135 pass 0 fail (new nav.test.mjs 4); tsc clean; build ok; e2e/board.spec.mjs 18 pass (new: arrows, Home, End and C with Escape focus return; toast stays while focused and Ctrl+Z undoes an archive; Delete then Ctrl+Z). Screenshots on port 8791 against a scratch vault with copies of 4 Library Nook boards: board at 1600, 1024, 768, scrolled edges at all three, C add field, ? sheet, Deleted toast with Ctrl+Z at 1024. All looked right. Scratch deleted.
Personas (Haiku, on this build): keyboard and screen reader 5 mixed (hit its turn limit; Space move, toast Undo and live text not reached), principal designer 6 mixed. Fixed: Escape after C dropped focus to body; scroll buttons over card controls; trash with no confirm (now undoable).
Reviews: Grok 4.7 FAIL 6 findings, Codex Astra FAIL 4 findings. Fixed: dead Undo under an inert #root (high), Ctrl+Z under an open menu (both), Escape focus loss, C under a list delete prompt, toast key text and aria-keyshortcuts ignoring a rebind, kbd moved out of the button name. Not fixed: Grok low, C and Ctrl+Z are swallowed (preventDefault in useShortcuts) while a card is grabbed; Codex medium, below.
Open items for the next session: (1) For the lead, web/src/useShortcuts.ts picks the first binding with matching keys before checking scope, so rebinding board.undo to a key another action owns (for example Ctrl+F) fails silently; Settings does not reject the clash. (2) For the lead, Tab from the top of the page takes 60+ stops before the board; the shell needs a skip link. (3) For the lead, at 1024 the chat list keeps 300 px and clips the third list (designer, medium). (4) Card drawer covers the board with no marker on the open card (designer, medium). (5) Light theme still not checked; the app has none yet. (6) Keyboard persona should rerun with more turns on Space move, toast Undo and live region text.
READY ebb10dd Board keys (arrows, Home, End, C, Ctrl+Z), undoable delete, undo toast on body that waits while focused, edge scroll buttons on a solid mask, e2e/board.spec.mjs 18 tests

### Slice B6 plan (02:30)
1. Merge canopy-night (lead slice 6a, qol multi-select) into night-board; Keyboard.tsx conflict unioned (bce6cbd).
2. No-vault onboarding (Sentiment panel 1 high 10): the Board empty state lists detected Obsidian vaults with one-click Link and a Settings link for any other folder; the palette shows a Notes row "Link an Obsidian vault to search notes" when no vault is linked.
3. Open card marker (B5 open item 4): the card whose drawer is open keeps a selected ring and aria-current while the drawer is up.
4. Verify: root and web unit tests, tsc, build, e2e/board.spec.mjs extended (link from the empty board, palette hint, open card marker), screenshots at 1600, 1024, 768.
5. Grok and Codex Astra review the slice diff; fix confirmed findings; READY line.

### Slice B6 result (03:05)
Shipped: no-vault onboarding (Sentiment panel 1 high 10). The Board page with no vault, or an unreachable one, lists the vaults Obsidian knows on this PC (web/src/board/LinkVault.tsx) with one-click Link, Saved and Open in Obsidian badges, and Choose a folder above the list for Settings; after a link, focus lands on the board heading and the link is announced. A failed lookup says so with Look again. The palette shows "Link an Obsidian vault to search notes" in Notes when no vault is linked and the query asks for notes, vault or obsidian (web/src/vault/palette.ts, one line in Palette.tsx). The card whose drawer is open keeps an accent ring and aria-current (B5 open item 4 closed). Shared fix: web/src/ui/GlassOverlay.tsx moves focus into a dialog when the opener goes inert (Settings opened from a page or the palette left focus on body).
Verified: root npm test 174 pass 0 fail; web unit tests 138 pass 0 fail; tsc clean; build ok; e2e/board.spec.mjs 21 pass (new: open card marker, palette hint opens Settings with focus inside, Link from the empty board focuses the board heading, failed lookup with Look again); e2e/qol.spec.mjs 8 pass after the GlassOverlay change. Screenshots on port 8791 with a scratch vault: no-vault board at 1600, 1024, 768, palette hint at 1024, open card marker with drawer at 1600, 1024, 768. All looked right. Scratch deleted, port 8791 stopped by PID.
Reviews: Grok 4.7 FAIL 6 findings, Codex Astra FAIL 3 findings (both: focus lost after Link, failed lookup shown as no vaults, layout shift when the list loads). Fixed all three plus Grok's unreachable-vault badges and Settings focus from the palette. Not fixed: Grok low, aria-current is not heard while the drawer is open (drawer name does not carry the card title). Not re-reviewed after fixes.
Open items for the next session: (1) Drawer dialog name could include the card title (Grok low). (2) Lead items from B5 still open: useShortcuts picks the first binding by keys before scope; 1024 chat list clips the third board list. (3) Light theme not checked; the app has none yet. (4) Keyboard persona rerun with more turns (B5 open item 6) not done this slice. (5) Feature freeze at 04:15: after that, bug fixes and tests only.
READY 734e03e No-vault board links a detected Obsidian vault in one click, palette offers to link a vault, open card marker, dialogs take focus from an inert opener, e2e/board.spec.mjs 21 tests

### Slice B7 plan (02:50)
1. Merge canopy-night (lead 6a and lane merges) into night-board; Keyboard.tsx conflict took canopy-night's order (2e2c2b3).
2. Settings Detected vaults (Sentiment panel 2 high 7): each row shows a visible Link or Linked action like the Board empty state, plain buttons instead of a radiogroup with no arrow keys, the link is announced.
3. Control contrast (panel 2 high 9): board and vault inputs, selects, search and tag field get a 3:1 border derived from tokens, so it also follows a future light theme.
4. Drawer dialog name carries the card title (B6 open item 1).
5. Verify tests, tsc, build, e2e/board.spec.mjs extended, screenshots 1600, 1024, 768; keyboard and Obsidian personas; Grok and Codex review; READY.

### Slice B7 result (03:07)
Shipped: Settings > Obsidian vault > Detected vaults is a list of buttons with a visible Link, Linking... or Linked action per row (Sentiment panel 2 high 7); the linked row has aria-current and the status line announces the link. Board and vault form controls (board search, new board, list rename, drawer description, selects, date, tag field, vault path and folder inputs) get a 3:1 border from `var(--control-border, color-mix(in srgb, var(--text-3) 70%, var(--raised)))` (panel 2 high 9 for board and vault). The card drawer dialog is named "Card details: <card title>" (B6 open item 1). After a delete or a one-card archive (card button, Delete key, drawer), focus moves to the next card, else the previous, else the list's Add card instead of falling to the page (keyboard persona high; nav.ts focusAfterRemove).
Verified: root npm test 174 pass 0 fail; web unit tests 143 pass 0 fail; tsc clean; build ok; e2e/board.spec.mjs 23 pass (new: drawer name carries the title, border 3:1 against fill and composited backdrop on board, drawer and vault settings, Settings Link flow, focus after Delete); e2e/qol.spec.mjs 9 pass. Screenshots on port 8791 with a scratch vault holding copies of 3 Library Nook boards: Settings vault before and after Link at 1600, 1024, 768, board and drawer at all three. All looked right. Scratch deleted, port 8791 stopped by PID.
Personas (Haiku, this build): keyboard and screen reader 6 mixed (high: focus to body after Delete, fixed; medium: Undo toast 15+ Tab stops away, Ctrl+Z works; 29 Tab stops to the first card; it reported the drawer name as "Card details", which the e2e test contradicts). Obsidian user 7 mixed (said there is no path entry, but the Vault folder field is on the page; palette "backups" found only the board note; third list clipped at 1024).
Reviews: Grok 4.7 FAIL 1 medium (color-mix border may drop under 3:1 in a light theme). Codex (header said gpt-6.1-sol) FAIL 3 (vault st-input borders still faint; Linking label stuck after a failed link; contrast test measured against body, not the overlay). All fixed in 80355bf. Not re-reviewed after fixes.
Open items for the next session: (1) For the lead's light theme: set --control-border per theme at 3:1; board and vault controls read it. The shared .st-input in settings.css still uses --border (1.2:1) for every other Settings field. (2) Undo toast is far in Tab order; consider moving focus to it only on request (F6 or a shortcut). (3) Palette searches note text but not individual board cards. (4) Lead items still open: 1024 chat list clips the third board list; useShortcuts picks the first binding by keys before scope. (5) Feature freeze 04:15: after that, bug fixes and tests only.
READY 80355bf Settings vault rows show Link or Linked, 3:1 control borders on board and vault, drawer named by card title, focus stays on the board after delete or archive, e2e/board.spec.mjs 23 tests

### Slice B8 plan (03:20)
1. Merge canopy-night (lead 6b light theme) into night-board; board.css conflict took the theme's --border-strong, vault.css override dropped (690bbe0).
2. Light theme on the board, card drawer, archive panel, undo toast, no-vault link screen and Settings vault: screenshots light and dark at 1600, 1024, 768; fix any color that fails in light (Fable worker, board.css and vault.css only).
3. Palette finds board cards (B7 open item 3): a Cards group from every Kanban board in the vault; Enter opens the board with that card's drawer (Opus worker: server/board.mjs search route, vault/palette.ts, board route deep link).
4. Verify tests, tsc, build, e2e/board.spec.mjs extended (light theme contrast, palette card hit opens the drawer), screenshots.
5. Grok and Codex review; fix confirmed findings; READY before the 04:15 freeze.

### Slice B8 result (03:37)
Shipped: merged canopy-night (lead 6b light theme); board and vault controls now use the theme's --border-strong and the vault-only border override is gone. Light theme checked on the board, card drawer, Archived panel, undo toast, no-vault link screen and Settings vault at 1600, 1024, 768: only tag chips failed (yellow, green, cyan at 3.1 to 3.5:1), now an oklch rule pins light tag text at 5.0 to 6.2:1 for every hue; dark unchanged. Palette finds Kanban cards (B7 open item 3): GET /api/boards/search reads every board in the vault (main lists, not the archive) and caches parsed boards by mtime; a Cards group with the board icon shows up to 4 cards with board and list; choosing one opens the board with that card's drawer open, matched by card text when Obsidian or a local edit moved it.
Verified: root npm test 180 pass 0 fail; web unit tests 146 pass 0 fail; tsc clean; build ok; e2e/board.spec.mjs 26 pass (new: card hit opens the drawer, card hit after Obsidian inserts a card above it, light theme chip text 4.5:1 and field borders 3:1). Screenshots of the palette Cards group and the drawer it opens, light and dark at 1600, 1024, 768, looked right. Scratch deleted, nothing left on port 8791.
Reviews: Grok 4.7 FAIL 4 (index drift opens the wrong card, search reads every file per query, Cards rows can be cut by the 50-row cap, oklch fallback), Codex (header said gpt-6.1-sol) FAIL 3 (index drift, uncached walk, stale rows selectable during the next search). Fixed: index drift (text match), walk cached by mtime, stale rows filtered to ones that still match. Not fixed: see open items. Not re-reviewed after fixes.
Open items for the next session: (1) Palette.tsx (shared) caps rows at 50 with notes and cards last, so a query that matches many chats or message hits can push the Cards group out; the lead could reserve vault rows. (2) Group headings in the palette are role=presentation, so a screen reader does not hear "Cards" (shared palette pattern). (3) A Kanban board file also shows in Notes with its raw markdown as the snippet; a board note could open the board in Canopy instead. (4) Light tag color uses CSS relative color syntax (Chromium 119+); older engines fall back to --tag-l 34%, below 4.5:1 for some hues. (5) Lead items still open: 1024 chat list clips the third board list; useShortcuts picks the first binding by keys before scope; undo toast far in Tab order. (6) Feature freeze 04:15: after that, bug fixes and tests only.
READY 81bd762 Board and vault on the light theme (tag chips 5:1), palette finds Kanban cards and opens the card drawer, e2e/board.spec.mjs 26 tests

### Slice B9 plan (03:40)
1. Merge canopy-night (lead slice 6c shell) into night-board; clean merge.
2. A Kanban board in the palette Notes group opens the board in Canopy, with "Kanban board: <list names>" as its snippet instead of raw markdown (B8 open item 3). Before the 04:15 freeze.
3. Persona complainers (Haiku: Obsidian user, keyboard and screen reader with more turns, principal designer) on board, drawer, palette cards and Settings vault at port 8791, light and dark; fix high ones as bug fixes.
4. Verify tests, tsc, build, e2e/board.spec.mjs extended, screenshots 1600, 1024, 768.
5. Grok and Codex review; fix confirmed findings; READY.
