Status 2026-11-22: parked. Kept as a record; not scheduled.

# Sidebar study: variants that drop the MonoCode skeleton

Nine static variants (five of the nav column beside a chat, four of Home), on the real tokens (`web/src/tokens.css`, `web/src/ui/tokens.css`, IBM Plex Sans from `web/node_modules`). `gen.py` writes all nine HTML files (variants a to e and the four Home variants), `shoot.mjs` takes the screenshots in WSL against the worktree served on 127.0.0.1:8947. Sample chats are made up; the projects are the ones on MAIN-PC.

Screenshots in `shots/`: variant-a to variant-d at 1712x1000 and 2560x1440, dark, scale 1. Both sizes checked: no text under 11.5 px, primary text is `--text` (#eaefeb).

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

## Round 2 (Josh: "I don't like either of those that much")

A and B were both dense lists in the same 336 px column. C and D change the material and the layout.

### Variant C, Hub cards

Library Nook's home page, vertical: a search field, a 3x2 grid of page tiles with live counts (Chats, Board, Inbox, Automations, Breeze, Forest), a Now grid of working cards, then one Nook project card per project (color art strip with a bottom fade, duck logo overlapping it, name, counts line, the three newest chats, "n more"). Loose chats below. Footer is the clock and the gear only.

### Variant D, Desk

The column goes away. A 56 px icon rail holds the mark, Search, New, the six pages, one duck per project (green or amber pip when it has work), and Settings. The chats live on a Home desk in the center: a banner with the 80 px fade, a page header (mark tile, "Canopy", host, date, counts), a Now row of working cards, a grid of Nook project cards with their chats, and loose chats. Opening a chat replaces the desk; the tab bar holds the open chats, and hovering a project duck on the rail will show its chats in a glass popover (not drawn).

## Coverage of today's controls

| Today (`web/src/Sidebar.tsx`) | Variant A | Variant B | Variant C | Variant D |
|---|---|---|---|---|
| Wordmark goes Home | header | header | header | rail mark |
| Search, New chat, Collapse | header icon buttons | header icon buttons; Collapse moves to the center pane's reopen rail | search field, New and Collapse in the header | rail buttons; the rail is the collapsed state |
| Board, Automations, Breeze, Forest, Chats, Inbox nav | one icon-button row, Inbox badge | segmented Chats, Board, Inbox, More menu | 3x2 tile grid with counts | rail icons, Inbox badge |
| Connector buttons on the icon rail | kept on the compact rail (unchanged) | kept on the compact rail (unchanged) | compact rail (unchanged) | on the rail under the pages |
| Canopies section | a fold group above Projects, same grammar | a "Canopies" chip filter plus their chats in the ledger | cards above Projects | rail avatars and desk cards |
| Projects label with New project | kept | project chips; New project from the chip row's plus | kept | desk section header plus |
| Project row: duck, name, hover New chat, chevron, menu | the fold summary | the chip and its context menu | the card head | the card head; rail duck opens the project |
| Per-project Chats and Automations segmented | "Automations n" sub menu row per group | Automations page under More; per-project count on the chip tooltip | counts line on the card; Automations tile for the page | same |
| Pinned label and folders | fold groups above the projects | a Pinned group at the top of the ledger | a Pinned card first | a Pinned desk section |
| Chat row: unread dot, shimmer, age, hover actions, rename, tags | kept on the child row | kept on the tile | kept on the card rows | kept on the card rows |
| Chat list search field and filter menu | the Search icon opens the palette scoped to chats; filter menu in the Projects label | filter chips replace the project filter; status filter in the group labels | the search field; filter in the Projects label | desk search; filter in the section header |
| Bulk bar | unchanged, overlays the column | unchanged | unchanged | overlays the desk |
| Needs-you bubble | amber count on the project summary and the footer line | the Needs you group | amber Now card and the count on the project card | amber Now card and the rail pip |
| Working card: duck, title, step, model, elapsed | the chat row shows dot, title and elapsed; the footer line shows the count | the Now group shows all of it | the Now grid | the Now row |
| Settings and clock footer | footer line with gear and clock | gear in the header; the clock moves to the center status strip | footer line, clock and gear | gear at the rail foot; clock in the desk status strip |
| Compact icon rail and pin | unchanged | unchanged | unchanged | the rail is the only column |

## Pros, cons, gotchas

Variant A. Pros: every chat stays under its project, so the tree Josh uses today keeps its shape; six pages in one row free 180 px of height. Cons: six unlabeled icons need tooltips to learn. Gotchas: a project with twenty chats needs the fold and the "show all" child; the Automations sub row needs a count per project from the server.

Variant B. Pros: the Now group is the Working card made first class, and what Josh looked at last is always at the top; the ledger is a Nook page shape MonoCode has nowhere. Cons: project context is one line of meta, not a tree; four pages fit the segmented control and three sit behind More. Gotchas: time groups need a stable boundary (local midnight) so rows do not jump during a session; a long title plus a long step line needs the second line to truncate.

Variant C. Pros: the Nook project card is the most recognizable Nook shape, and every project's state reads at a glance. Cons: cards cost height, so a fourth project scrolls below the fold at 1712x1000. Gotchas: the art strip needs a color or banner per project (projects already carry a color); page tile counts need cheap server counts.

Variant D. Pros: the furthest from MonoCode; the desk is a Nook page with a banner, and the chat view gets the full width. Cons: no chat list beside an open chat, so switching chats is a rail hover or a tab. Gotchas: the rail popover needs the same keyboard roving as today's list; the desk must stay fast with hundreds of chats (windowed cards).

## Not in the mock

The duck is a stand-in drawing; the build uses `DuckArt` from `web/src/mascot/Duck.tsx`. Hover states, menus, the bulk bar, the compact rail and the phone drawer are not drawn.

## Round 3: the pick, and Home

Josh picked C's page tiles with A's project fold groups. `variant-e.html` is that combination and is the sidebar comp for the build.

Home variants, drawn beside the picked sidebar (`variant-home-a.html`, `variant-home-b.html`). Today's Home is a greeting, a range control, a four-number slab with icons in circles, a commit heatmap, Busy hours, Agent time and Productivity tiles. Both variants keep the data and drop the dashboard slab.

- Home A, Hub: a banner with the 80 px fade and a Nook page header (mark tile, greeting, date, hosts, counts), four Nook stat tiles, project cards with a 14-day token sparkline each, then Usage by model as stacked day bars beside a Now column and Recent chats, with the commit heatmap under Usage.
- Home B, Journal: the same header, then the day as a timeline (hour marks on a rail, one glass row per chat with step, model, duration and cost, newest first) and a side column with the stat tiles, a usage donut by model and the project cards.

Not drawn: the range control (Today, 7 days, 30 days, All time), the layout and edit menu, custom data sets and the Add widget tray. They keep their places in the header actions.

## Round 4: bolder Home (Josh: the grids were boring)

- Home X, From above: a plain-words status sentence in large type, then one living map. Each project is a tree crown seen from above, sized by 7-day tokens; chats are leaves, a working chat is a green bud with a ring, a waiting one is amber, done leaves fade. Loose chats are saplings. The team's groves sit faint on the right until hover. A thin Today strip of hours at the bottom.
- Home Y, Briefing: the app talks. A dated briefing in sentences, every chat a chip you can click, the waiting one with its Reply button inline, the team in one line. Below the fold: usage bars, project cards, the team and plans.
