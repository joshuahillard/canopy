# Project page study: what opens when you click a project in the sidebar

Two static variants of the project "canopy" with the same four things: 4 chats, 3 automations with run states, a board column with 3 cards, a files list. Sample data is made up. `gen.py` writes `variant-a.html` and `variant-b.html`, `page.css` and `study.css` hold study-only layout, `shoot.mjs` takes the screenshots in WSL (serve the repo root on localhost:8947 first). Colors, type, glass and radii come from `web/src/tokens.css` and `web/src/ui/tokens.css`.

Shots in `shots/`: variant-a and variant-b at 1712x1000 and 2560x1440, dark, scale 1. Checked in the browser: no text under 11.5 px, primary text is `--text` (#eaefeb). Secondary lines use `--text-2` (#b7c2bb), as in the surface study.

Today: Canopies and sidebar projects are separate concepts. A Canopy page (`CanopyView.tsx`, route `?view=canopy&id=&mode=`) has a bar with a Chat / Automations switch, a chat pane, and a resizable details aside (`CanopyDetails.tsx`). Sidebar projects (`Sidebar.tsx`, `projects/`) only expand to chat rows.

## Variant A: project opens the Canopy layout, extended

Bar with Chat / Automations, the project chat in the middle, the details aside carrying Automations, a Board column and Files. The project's chats nest under it in the sidebar.

- Reuses: `CanopyView` shell, `Segmented`, `cn-aside` and its resize and persisted width, `AutomationsPage`/`Habits` rows, `CanopyFiles` list patterns, `route.ts` mode plumbing.
- Cost: medium. Make `CanopyView` take a project as well as a Canopy (it is typed to `CanopySummary`), add a `project` route kind and a `board` and `files` tab to `CanopyDetails`, feed `useHabits` and the board column by project root. Roughly 6 to 8 files touched.
- Pros: one page shape to learn and maintain; Chat and Automations modes come for free; the aside is already resizable and remembered.
- Cons: the page opens on a chat, so a project with no chat has no natural home; four things share a 26 rem aside, so board and files are cramped and the chat gets the most room; "project" and "Canopy" blur into one idea.
- Gotchas: a Canopy has exactly one ongoing chat, a project has many, so the center pane needs a chat picker or the sidebar tree must carry it. Habits are keyed by Canopy id today, not by project root. `Segmented` options are fixed at two; adding a tab changes the URL shape (`mode=`) and its tests (`canopyView.test.mjs`). Details panel is hidden in Automations mode, so board and files vanish there.

## Variant B: separate project page

A purpose-built page: header with path, branch and counts, then four glass panels (Chats, Automations, Board, Files) in a 2x2 grid. Clicking a chat opens it in the normal chat view.

- Reuses: kit and glass classes, `ProjectRow`/`useProjects`, row components from the sidebar and `AutomationsPage` rows, board card component and API in `web/src/board/`, file row styling from `CanopyFiles`.
- Cost: higher. New view and route, new CSS, a project-scoped feed for each of the four panels (chats by project, habits by project, board column by project, file listing by root). Roughly 8 to 12 files, plus a new e2e spec.
- Pros: all four things are visible at once with no mode switch; works with zero chats; keeps Canopies and projects as clearly separate ideas; room to grow (a panel can get a "see all").
- Cons: a second page layout to keep consistent with DESIGN.md; duplicates some list code unless rows are extracted first; one more screen between the user and the chat.
- Gotchas: the grid leaves empty space with sample-sized data, so panels need empty and overflow states (scroll inside each panel, not the page). A click on a project must decide between opening this page and expanding its chat rows, so the sidebar needs a clear target for each (row click versus chevron). Board data is not project-scoped today, so the column needs a filter rule (card to project) before this can be real.

## Difference in one line

A grows the Canopy page to take a project (cheaper, chat-first, cramped board and files); B adds a dashboard-style project page (costlier, all four at once, no chat required).
