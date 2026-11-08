# Sidebar study: two variants that drop the MonoCode skeleton

Two static variants of the nav column beside a chat, on the real tokens (`web/src/tokens.css`, `web/src/ui/tokens.css`, IBM Plex Sans from `web/node_modules`). `gen.py` writes the two HTML files, `shoot.mjs` takes the screenshots in WSL against the worktree served on 127.0.0.1:8947. Sample chats are made up; the projects are the ones on MAIN-PC.

Screenshots in `shots/`: variant-a and variant-b at 1712x1000 and 2560x1440, dark, scale 1. Both sizes checked: no text under 11.5 px, primary text is `--text` (#eaefeb).

## What reads as MonoCode in today's sidebar

Side by side with `docs/private/mockups/monocode-sidebar-reference.png`, the current column shares MonoCode's skeleton: a vertical stack of icon-plus-label nav rows at the top (Search, Board, Automations, Breeze, Forest, Chats, Inbox against MonoCode's Search, Inbox, Notes, Automations), a Projects label with a plus, project rows with a colored icon and counts, a Working card docked at the bottom with duck, title, step and model lines, and a Settings row with the clock as the footer. The 2026-11-07 surface study (Grove) nested chats under projects but kept all four of those.

Both variants remove the nav stack, the bottom Working card and the Settings footer row, and keep every function.

## Variant A, Shelf

Library Nook's sidebar grammar: collapsible groups with sub menus, the way a Nook project folds into Guides, Lists and Records.

- Header: Canopy mark and wordmark, then Search, New chat and Collapse as 28 px icon buttons.
- One row of six 32 px glass icon buttons for the pages (Chats, Board, Inbox with a count badge, Automations, Breeze, Forest), the open one accent-tinted. Tooltips carry the names.
- Projects as fold groups: chevron, duck, name, and counts on the right (chats, working in green, needs you in amber). Chats nest 34 px in with a status dot and age; a quiet "Automations n" sub menu row closes each group. A folded group shows only its counts.
- Loose chats under their own label.
- Footer: one hairline status line, "3 working · 1 needs you", the clock and a Settings gear. No card.

## Variant B, Ledger

Library Nook's journal: chats as a day ledger grouped by time, projects as filters.

- Header: mark and wordmark, then Search, New chat and Settings.
- A sliding-pill segmented control for the pages: Chats, Board, Inbox with its count, More (Automations, Breeze, Forest).
- A chip row of project filters with each project's color: All, canopy, two-pc, agent-rules.
- Groups by time with Nook labels and counts: Now (the working chats, with step line), Needs you, Today, Yesterday, This week. Each tile is two lines: dot, title and age; then project swatch, model and current step.
- No footer. The list runs to the bottom edge.

## Coverage of today's controls

| Today (`web/src/Sidebar.tsx`) | Variant A | Variant B |
|---|---|---|
| Wordmark goes Home | header | header |
| Search, New chat, Collapse | header icon buttons | header icon buttons; Collapse moves to the center pane's reopen rail |
| Board, Automations, Breeze, Forest, Chats, Inbox nav | one icon-button row, Inbox badge | segmented Chats, Board, Inbox, More menu |
| Connector buttons on the icon rail | kept on the compact rail (unchanged) | kept on the compact rail (unchanged) |
| Canopies section | a fold group above Projects, same grammar | a "Canopies" chip filter plus their chats in the ledger |
| Projects label with New project | kept | project chips; New project from the chip row's plus |
| Project row: duck, name, hover New chat, chevron, menu | the fold summary | the chip and its context menu |
| Per-project Chats and Automations segmented | "Automations n" sub menu row per group | Automations page under More; per-project count on the chip tooltip |
| Pinned label and folders | fold groups above the projects | a Pinned group at the top of the ledger |
| Chat row: unread dot, shimmer, age, hover actions, rename, tags | kept on the child row | kept on the tile |
| Chat list search field and filter menu | the Search icon opens the palette scoped to chats; filter menu in the Projects label | filter chips replace the project filter; status filter in the group labels |
| Bulk bar | unchanged, overlays the column | unchanged |
| Needs-you bubble | amber count on the project summary and the footer line | the Needs you group |
| Working card: duck, title, step, model, elapsed | the chat row shows dot, title and elapsed; the footer line shows the count | the Now group shows all of it |
| Settings and clock footer | footer line with gear and clock | gear in the header; the clock moves to the center status strip |
| Compact icon rail and pin | unchanged | unchanged |

## Pros, cons, gotchas

Variant A. Pros: every chat stays under its project, so the tree Josh uses today keeps its shape; six pages in one row free 180 px of height. Cons: six unlabeled icons need tooltips to learn. Gotchas: a project with twenty chats needs the fold and the "show all" child; the Automations sub row needs a count per project from the server.

Variant B. Pros: the Now group is the Working card made first class, and what Josh looked at last is always at the top; the ledger is a Nook page shape MonoCode has nowhere. Cons: project context is one line of meta, not a tree; four pages fit the segmented control and three sit behind More. Gotchas: time groups need a stable boundary (local midnight) so rows do not jump during a session; a long title plus a long step line needs the second line to truncate.

## Not in the mock

The duck is a stand-in drawing; the build uses `DuckArt` from `web/src/mascot/Duck.tsx`. Hover states, menus, the bulk bar, the compact rail and the phone drawer are not drawn.
