# Board library research (2026-11-04)

Context: web/package.json has react ^19, react-dom ^19, TypeScript ^5.8 and no drag library. Board.tsx hand-rolls pointer drag on HTML5 DragEvent (drag ref, dropAt, colDrop, dragOverCards, columnDragOver) and a keyboard drag (grab state, arrow keys, Space to drop, Escape to cancel, aria-live announcements). Column.tsx and Card.tsx host the handlers. Storage is Obsidian Kanban markdown, merged by merge.ts.

Sources: npm registry metadata and project pages. Bundle sizes and download counts were not checked against bundlephobia; Variant B records the measured size of the dnd code it bundled.

## Ranked shortlist

| Rank | Library | License | Maintenance | Theming | Fit |
|---|---|---|---|---|---|
| 1 | @atlaskit/pragmatic-drag-and-drop 4.x | Apache-2.0 | Atlassian, used in Jira and Trello | Headless, no CSS, no React peer dependency | Best. Wraps the native HTML5 drag we already use |
| 2 | @dnd-kit/core 6.3 + @dnd-kit/sortable | MIT | Stable; new work moved to @dnd-kit/react | Headless | Good. Owns keyboard drag and announcements |
| 3 | @dnd-kit/react 0.5 | MIT | Pre-1.0 rewrite, React 18 and 19 | Headless | API may still change |
| 4 | @hello-pangea/dnd 18 | Apache-2.0 | Maintained fork of react-beautiful-dnd, React 18 and 19 | Inline styles | Fine for plain lists, awkward for swimlanes |
| 5 | shadcn kanban examples (dice-ui and others) | MIT | Copy-in examples built on dnd-kit | Tailwind and shadcn, which we do not use | Reference only |
| 6 | @asseinfo/react-kanban 2.2 | MIT | React peer capped at 17 | Own CSS | Reject |
| 7 | react-trello | not verified | Looks abandoned (not verified) | Own CSS | Reject |
| 8 | Tremor | Apache-2.0 (not verified) | Charts and KPI blocks, no kanban | Tailwind | Not a board library; only useful for dashboard charts |
| 9 | Plane, Focalboard, Wekan | AGPL or similar (not verified) | Full apps, not components | n/a | Pattern reference only |
| 10 | obsidian-kanban plugin | GPL-3.0 | n/a | n/a | Do not copy its code; our parser stays our own |

## Recommendation

Adopt @atlaskit/pragmatic-drag-and-drop for the pointer path and keep our keyboard grab mode.

- It wraps native drag events, which Board.tsx already uses, so the swap is mechanical and merge.ts, the busy guard and the markdown round trip stay as they are.
- It ships no CSS, so tokens.css and board.css stay in charge of the look.
- No React peer dependency, so React 19 is not a concern.
- Its hitbox package gives closest-edge drop indicators and its auto-scroller scrolls long columns during a drag; today we hand-compute the first and lack the second.
- Apache-2.0, maintained by Atlassian.

Links: https://atlassian.design/components/pragmatic-drag-and-drop , https://github.com/atlassian/pragmatic-drag-and-drop , https://www.npmjs.com/package/@atlaskit/pragmatic-drag-and-drop

Runner-up: @dnd-kit/core with @dnd-kit/sortable (https://dndkit.com) if we want the library to own keyboard drag too.

No dashboarding library replaces the board itself. The board's real problems were in the sync logic (fixed in server/autoBoards.mjs and Board.tsx on this branch) and in control styling, and no library fixes either.

## What would change in web/src/board

- Board.tsx: cardDragStart, columnDragStart, dragOverCards, columnDragOver, clearDrag, the Drag and ColDrop types and the dropAt and colDrop state become draggable(), dropTargetForElements() and monitorForElements() calls.
- Card.tsx and Column.tsx: the onDragStart, onDragOver and onDrop props go; elements attach through refs.
- Kept: moveCard, moveList, dropPatch (view.ts), the keyboard grab effect, the announce region, merge.ts and the markdown parser.

## Risks

- The library has no keyboard drag or announcements. We keep ours.
- Native drag has weak touch support. Canopy is a desktop app; check that Tauri's file-drop handler does not swallow drops in WebView2 and WKWebView.
- The gain is modest: auto-scroll, drop indicators and fewer edge cases. Josh decides through the variant pick.
