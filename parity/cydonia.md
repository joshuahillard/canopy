# Cydonia parity (2026-11-01)

Sources: cydonia.sh pages fetched today. Our-app status comes from CHAT-SURFACE-BRIEF.md plus a grep of web/src/index.html (one hit each for "Pane" and "palette", no aria, no split, no notification code). Treat HAVE/PARTIAL as unverified against running code. Cydonia is Rust/GPUI, MIT, macOS/Linux/Windows (compare page). The compare page and docs are the only sources; no reviews or GitHub page were found (web search returned nothing on Cydonia). [DATA NEEDED: GitHub repo URL, third-party reviews]

| Feature | Cydonia (URL) | Ours |
|---|---|---|
| ACP agents, any in registry or custom command | https://cydonia.sh/compare/monocode ; registry use since v0.1.11, https://cydonia.sh/changelog/ | MISSING (we spawn claude stream-json; Codex/Cursor are phase 3) |
| Agent profiles (name, project, program, mode, model) | changelog v0.2.7 | PARTIAL (New session takes cwd, model, prompt) |
| Skills list, per-agent toggle | changelog v0.2.8 | MISSING |
| Tabs, one entry per tab; stacks per pane | https://cydonia.sh/docs/working/spaces/ | PARTIAL (tabs planned phase 1) |
| Split panes, drag entries between them | same | PARTIAL (two panes planned phase 1) |
| Spaces: saved pane arrangements spanning projects | same | MISSING |
| Right panel: Review, Terminal, Files; remembers tab and width; covers column when narrow | same | PARTIAL (tree, Files changed, Details; no terminal) |
| Git review with highlighted diffs, collapsible hunks | changelog v0.1.5 | MISSING (phase 3) |
| Agent worktrees under .cydonia/worktrees | changelog v0.1.25 | MISSING (phase 3, on request) |
| Articles (Markdown, covers, comments) | https://cydonia.sh/ ; MCP article_* tools, https://cydonia.sh/docs/agents/mcp/ | MISSING |
| Boards: columns, cards, lane or list view, label, blockers, busy tag | https://cydonia.sh/docs/working/boards/ | MISSING |
| Tables (records, 200-row preview, off by default) | same | MISSING |
| Storage in gitignored .cydonia/ (Markdown, SVG, state.db, TOML, session JSON) | https://cydonia.sh/ | MISSING |
| MCP server on 127.0.0.1:7457 (project, article, board, session, workspace, browser tools; write/delete flags hide tools; all-or-nothing batches) | https://cydonia.sh/docs/agents/mcp/ | MISSING |
| Agents tag cards busy and set blockers (board_set_card_busy) | https://cydonia.sh/docs/agents/orchestration/ | MISSING |
| Run a card or whole column as a session; target order: last session, recent, new; busy/blocked skipped | same | MISSING |
| session_send from one agent to another | MCP page | PARTIAL (Monos-style dispatch cards show subagents; no cross-session send) |
| Session status: spinner, permission ring, failed "!", finished-off-screen dot; space shows most urgent | orchestration page | PARTIAL (status dot, Waiting-on-you cards in phase 2) |
| Desktop notification when a turn ends in background | changelog v0.1.8 | MISSING |
| Keyboard: Cmd+K palette, N/Opt+N new session, B sidebar, L right panel, J terminal, Shift+F files, Shift+G review, Ctrl+Tab entries, 1-9 tabs, W close, [ ] back/forward, F find card; rebindable | https://cydonia.sh/docs/reference/keyboard/ | PARTIAL (Ctrl+K palette planned; no rebinding) |
| Theming: separate light and dark themes, color pickers, floating or flat layout, blur slider | changelog v0.1.23-0.2.2 | PARTIAL (Nook look only; one theme) |
| Accessibility | none documented; only caret outline kept visible when inactive (v0.1.26) and readable selected text (v0.2.1) | MISSING (no aria in index.html) |
| Backups and rolling back | https://cydonia.sh/docs/general/backups/ (not read) | MISSING |
| Browser tabs agents can drive | changelog v0.1.20 | MISSING, low value |

Counts: HAVE 0, PARTIAL 7, MISSING 17 (24 rows).

## Ideas that fit Josh's vault

1. Pipeline board. Operations/Pipeline/ holds Pipeline.md plus stage notes. Read it as a board: one column per stage, one card per note, no database. Cydonia's boards are plain files too, so the match is direct. Cards would carry the vault's title/aliases frontmatter.
2. Run a card as a session. Card text becomes the first prompt in a chosen project cwd. Skip busy or blocked cards, record the session id on the card (frontmatter field).
3. Busy and blocked tags written by the agent. Needs a small local MCP server or an HTTP endpoint, loopback only, with a write=false mode. This replaces the hand-written Handoff notes for status.
4. Urgency roll-up: asking > failed > finished > running on the sidebar and Home tab. Cheap and fits the existing status dot.
5. Background notification when a turn finishes or needs Allow/Deny. Useful with two PCs.
6. Rebindable shortcuts and an explicit accessibility pass (labels, focus order, reduced motion). Cydonia does not lead here, so this is a chance to beat it.

Skip: ACP registry and browser tools until phase 3; tables (no stated use for Josh).
