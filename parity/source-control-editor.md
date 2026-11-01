# Parity: editor, diff review, source control, files, search, terminal

Reference: monocode-ref v0.16.0. Paths under crates/. Note: the reference UI is native Rust (GPUI), not the Tauri/TypeScript shell. Our side: web/src/RightPanel.tsx and server/server.mjs. Greps for monaco, codemirror, xterm, git status, git diff and /api/files or /api/git found nothing in web/src or server (only a placeholder in RightPanel.tsx and a mock events.json hit). So every row below is MISSING unless marked.

Evidence level: symbols and file sizes read from source; behavior not run. Review comments and hunk revert were located by test names, not by reading the UI code.

## File editor
- Editor component: monocode-gpui/src/file_editor.rs (FileEditor, 1551 lines) plus file_editor/{search,selection,chrome,diff,media,video}.rs. Custom native editor, not Monaco. Ours: MISSING. Gap: no editor of any kind.
- Syntax highlighting: monocode-gpui/src/editor_syntax.rs (tree-sitter, `Lang`, `language_for_path`). Ours: MISSING.
- Lint and format: editor_analysis.rs runs bundled assets/native-editor.js in an embedded JS context; file_editor.rs `format_document`. Ours: MISSING.
- Save: file_editor.rs `schedule_autosave`, `reload`, `edited`. Ours: MISSING. Needs a file read/write API on the server.
- Find and replace in file: file_editor.rs `open_search`, `find_matches`, `step_match`, `replace_matches`. Ours: MISSING.
- Word wrap, markdown and SVG preview: `toggle_word_wrap`, `toggle_preview`, `update_preview`; image and video panes in file_editor/media.rs, video.rs. Ours: MISSING (low priority).
- Open from chat: tool and file links open a FileEditor tab; pane model in pane_layout.rs. Not read in detail. Ours: MISSING.
- Open in external editor: monocode-core/src/external_editor.rs (`installed`, `open`). Ours: MISSING.

## Diff review
- Per-file diff data: monocode-core/src/diff.rs (`build_unified_file`, `fold_unified_lines`) and scm/review.rs (`file_diff`, `diff_files`, `review_index`). View: monocode-gpui/src/diff_view.rs (1949 lines), review.rs (2328 lines). Ours: MISSING.
- Hunk-level stage: diff.rs `stage_chunk`; scm/review.rs `stage_contents`. Ours: MISSING.
- Hunk revert: scm.rs `discard_file`; test `discard_keeps_staged_hunks` in scm/tests.rs. Whether the UI offers per-hunk revert is [DATA NEEDED: not read]. Ours: MISSING.
- Staged versus unstaged: review.rs `entries(files, staged)` puts staged first and scopes to one side; `file_diff(cwd, relative, staged)`. Ours: MISSING.
- Stage and unstage all: scm.rs `stage_all`, `unstage_all`, `unstage_file`. Ours: MISSING.
- Stage folders: git_status.rs rolls child status up to folders (`priority`, `parent`). Folder-level stage action [DATA NEEDED: not confirmed]. Ours: MISSING.
- Commit from the app: scm tests `commit_clears_staged_files`, `commit_amend_rewrites_head_with_staged_changes`, `commit_reports_signing_failure_with_hint`; scm/text.rs `commit_message_prompt` generates a message with an agent. Ours: MISSING. Note signing hint matters here: our agent-rules commits are signed.
- Push and commit-push: conversation/git_actions.rs `GitAction {Stage, Commit, CommitPush, Push}`, a pill after a turn scoped to the agent's own changes (git.rs `session_changes`). Ours: MISSING.
- Review comments: diff.rs `comment_location`, `format_comment` turn a line comment into a message to the agent. Ours: MISSING.
- Commit diffs: scm/review.rs `commit_files`, `commit_file_diff`. Ours: MISSING.
- Per-session changes in the transcript: transcript/git_turns.rs, session_review.rs. Ours: MISSING.
- Files-changed list: ours PARTIAL at most. RightPanel.tsx has a "Files changed" section that only says "Git status for this folder arrives in phase 2."

## Source control panel
- Branches and checkout: monocode-core/src/git.rs (`Branch`, `snapshot`, `checkout`, `create_branch`); picker git_picker.rs. Ours: MISSING.
- Worktrees: git.rs `worktrees`, `create_worktree`, `create_named_worktree`; host/git-worktrees.ts; worktree_management.rs. Ours: MISSING (brief puts it in phase 3).
- Commit graph: monocode-gpui/src/git_graph.rs. Ours: MISSING.
- Status cache: git_cache.rs, git_status.rs, fs_watch.rs. Ours: MISSING.
- GitHub PRs and issues: monocode-core/src/inbox/github.rs (`GitHubWorkItem`, `...Comment`, `...Commit`, `...Thread`, `GitHubPrFile`, `GitHubPrDiff`, `GitHubPrChecks`). Timeline is comments, commits and threads, with CI checks. Ours: MISSING.
- Azure DevOps: inbox/azure_devops.rs (work items, threads, `AzureDevOpsMrFile`). Ours: MISSING.
- Also in the reference: GitLab, Jira, Linear (inbox/*.rs); notifications/github_activity.rs. Ours: MISSING, out of scope unless wanted.

## File tree and search
- File tree: monocode-gpui/src/explorer.rs; file list core files/index.rs (`list_project_files`); remote variant files/remote.rs. Ours: MISSING.
- Search in files: core search/project.rs (`search_project`), monocode-gpui/src/project_search.rs. Ours: MISSING.
- Global palette over sessions and files: core search.rs (`Scope`, `Hit`, `grouped`). Ours: PARTIAL. web/src/Palette.tsx exists (Ctrl+K); it was not checked for file scope, and the sessions scope is assumed.

## Terminal panes
- Terminal: monocode-gpui/src/terminal.rs (alacritty_terminal grid) and shell/terminal_dock.rs (dock, 1195 lines). Ours: MISSING. No pty or xterm in our tree.

## Counts
Rows marked: HAVE 0, PARTIAL 2 (Files changed placeholder, Palette), MISSING 28 (rows including the unconfirmed hunk revert and folder stage).

## Smallest first slice for us
Server routes for git status, per-file unified diff, and file read, then fill the Files changed section. Everything above it (editor, hunk stage, commit) depends on those routes.
