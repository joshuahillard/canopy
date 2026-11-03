# Board ClickUp report, 2026-11-03
Branch board-clickup off canopy-night. Not merged.

| Section | Result | Evidence |
|---|---|---|
| 1. Inline key:: value fields, per-board options | PASS | fields.test.mjs, boardCfg.test.mjs, server round-trip test, FieldSettings sheet |
| 2. Card face | PASS | screenshots |
| 3. Columns (bar, count, points, WIP, collapse) | PASS | check.mjs 1-2 |
| 4. Toolbar (group, swimlanes, filters, sort, Me, views) | PASS | view.test.mjs, check.mjs 3-8 |
| 5. Attention panel + summary | PASS | health.test.mjs, check.mjs 11 |
| 6. Bulk edit | PASS | check.mjs 9 (one save per action; selection kept) |
| Audit item 3: clipping at 1280/1024, arrow over header | PASS | status-1280.png, status-1024.png |

Tests: web unit tests 103/103 pass; npm test 334/334 pass; web build pass; cargo check Finished; headless check.mjs 11/11 PASS, no console errors.
Storage: fields are Dataview lines under the title (due stays @{date}); board config is a "canopy" key in %% kanban:settings; collapse uses list-collapse; merge.ts merges settings three ways.
Screenshots: status-light/dark, owner-light/dark, status-by-owner-lanes-light/dark, attention-light/dark, status-1280, status-1024.
Open: e2e suite not run; Obsidian keeping the canopy key on its own save not checked; status columns show a color bar only when a list color is set; old machine/model/folder/tag filters still sit beside the toolbar.
