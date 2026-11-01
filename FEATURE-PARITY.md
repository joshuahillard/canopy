# Feature parity: MonoCode v0.16.0 and Cydonia vs Agent Watch

Counts are copied from each parity file. This file adds no new audit. Each area lists its ten most important MISSING items in Josh's priority order: sessions and chat, accessibility, layout and keys, providers and remote, source control, Monos and automations, then Cydonia.

## Summary

| Area | HAVE | PARTIAL | MISSING | Detail file |
|---|---|---|---|---|
| Sessions and chat | 6 | 10 | 50 | [sessions-chat.md](parity/sessions-chat.md) |
| Accessibility | 4 | 8 | 7 | [accessibility.md](parity/accessibility.md) |
| Layout, worktrees, keys | 7 | 14 | 56 | [layout-worktrees-keys.md](parity/layout-worktrees-keys.md) |
| Providers, settings, remote | 0 | 4 | 22 | [providers-settings-remote.md](parity/providers-settings-remote.md) |
| Source control and editor | 0 | 2 | 28 | [source-control-editor.md](parity/source-control-editor.md) |
| Monos, operator, automations | 0 | 9 | 31 | [monos-operator-automations.md](parity/monos-operator-automations.md) |
| Cydonia | 0 | 7 | 17 | [cydonia.md](parity/cydonia.md) |

The layout count is the file's own approximation. The source control count includes rows the file marks as unconfirmed. The Monos file has one item marked DATA NEEDED, which is not counted.

## Sessions and chat

Detail: [sessions-chat.md](parity/sessions-chat.md)

1. Claude spawn with stream-json and a permission prompt over stdio (row 1)
2. User turn written to stdin as stream-json (row 2)
3. Start and resume, only when cwd and account match (row 3)
4. Init handshake (row 4)
5. Control request and response ids (row 5)
6. Allow and Deny reply, with edited input (row 36)
7. Permission request parse (row 35)
8. Interrupt and process stop (row 6)
9. AskUserQuestion form (row 39)
10. Composer stop button and message queue while busy (rows 50, 48)

## Accessibility

Detail: [accessibility.md](parity/accessibility.md)

The file has seven MISSING rows. Items 8 to 10 come from its WCAG section, where neither app is fully covered.

1. Focus trap and inert background
2. Tabs semantics: roles, keys, tab stops
3. Clicks on non-button elements (tabs, timeline)
4. aria-live on the chat stream
5. sr-only class
6. Skip link
7. Text size setting
8. Focus return after closing overlays
9. Keyboard reach for tree nodes, timeline bars and Flow nodes
10. Reduced motion for pulse and spin

## Layout, worktrees, keys

Detail: [layout-worktrees-keys.md](parity/layout-worktrees-keys.md)

1. Sidebar toggle (Mod+B)
2. Command palette commands (Mod+Shift+P), beyond sessions
3. Pin sessions
4. Session folders
5. Rename session
6. Split down
7. Reopen closed tab
8. Add project by opening a folder (Mod+O)
9. Settings screens
10. Keybinding rebinding UI

## Providers and remote

Detail: [providers-settings-remote.md](parity/providers-settings-remote.md)

1. Codex app-server JSON-RPC client
2. ACP client for Cursor
3. ACP for Grok Build, on the same client
4. Host process that owns provider sessions
5. SSH host install per PC, as a plain script
6. Host auth with a device token
7. Model and effort lists read from each CLI
8. Access modes mapped to permission mode
9. Per-profile accounts and config home
10. Session defaults

## Source control and editor

Detail: [source-control-editor.md](parity/source-control-editor.md)

1. Git status route on the server
2. Per-file unified diff
3. Staged and unstaged diff views
4. Stage and unstage files
5. Commit from the app, with signing support
6. Push and commit-and-push action
7. Review comments sent to the agent
8. File tree
9. File editor with save
10. Branch list and checkout

## Monos, operator, automations

Detail: [monos-operator-automations.md](parity/monos-operator-automations.md)

1. sessions.send to idle sessions
2. Completion reports back to the Mono chat
3. sessions.start from chat
4. /operator app access per thread
5. SOUL.md standing instructions
6. Memory file with search
7. Heartbeat digest
8. Scheduled habits
9. Project automations on triggers
10. Notifications with mute and sound cues

## Cydonia

Detail: [cydonia.md](parity/cydonia.md)

1. ACP agents from the registry or a custom command
2. Git review with highlighted diffs
3. Boards from plain files
4. Run a board card as a session
5. Loopback MCP server with a write flag
6. Agents tag cards busy or blocked
7. Background notification when a turn ends
8. Per-agent skills list
9. Saved pane arrangements (Spaces)
10. Articles

## Build order

Wave A

1. Session engine: Claude stream-json, with Allow and Deny
2. Composer wired to the session engine
3. Accessibility fixes
4. Shortcuts, sidebar, settings
5. Canopy rename. [DATA NEEDED: the parity files do not define Canopy]

Wave B

1. SSH host per PC
2. Codex app-server
3. ACP client for Cursor and Grok Build
4. Worktrees
5. Diff review
6. Boards from the vault Pipeline folder


Canopy is the new app name Josh chose on 2026-11-01; it replaces Agent Watch.
