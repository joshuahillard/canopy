# Parity: layout, worktrees, keys (MonoCode v0.16.0 vs Agent Watch)

Ref root: monocode-ref. Ours: agent-watch/web/src. Marks: HAVE, PARTIAL, MISSING.
Verified by reading file lists, symbols and strings; behavior inside large files (Sidebar.tsx, SettingsView.tsx) not exercised.

## Projects
- Add project: ref src/app/shell/ProjectRail.tsx, "App: Open Project" (Mod+O), features/projects/ui/CwdPicker.tsx. Ours: groups come from observed sessions (Sidebar.tsx ProjectRow). MISSING: no add/open folder.
- Remove project: ref features/projects/ui/RemoveProjectDialog.tsx. MISSING.
- Recent projects: ref features/projects/model/recents.ts. MISSING.
- Project groups: ref features/projects/model/projectGroups.ts. PARTIAL: ours groups by project and machine, not user-defined.
- Per-project settings: ref project logo, mascot, chat background (ProjectBackgroundDialog.tsx, projectLogos.ts, projectMascots.ts), project worktrees setting. MISSING.
- Project search/picker: ref features/projects/ui/SearchableProjectPicker.tsx. PARTIAL: Palette.tsx lists sessions and subagents, no project picker.
- Project rail with prev/next: ref ProjectRail.tsx, "Project: Previous/Next". MISSING.
- Remote projects: ref features/connections/model/remoteProjects.ts, src-tauri remote_ssh.rs. PARTIAL: ours groups by machine dot only, no remote open.

## Sidebar
- Session list: ref app/shell/Sidebar.tsx. Ours Sidebar.tsx SessionLine. HAVE.
- Status dot and busy/waiting counts: ref statuses; ours statusColor, working/waiting counts (Sidebar.tsx ~L99). HAVE.
- Needs-attention badge: ref notifications + inbox (features/inbox). PARTIAL: counts only, no inbox.
- Folders: ref createFolderWithSessions, folderAccent in Sidebar.tsx. MISSING.
- Drag reorder: ref reorderSessionFolders, shared/lib/drag. MISSING.
- Pin sessions: ref onPinSession, Pin icon, pinned section collapse. MISSING.
- Archive and archive view: ref onArchiveSession, settings "archive", "Session: Archive". PARTIAL: ours hides old ended sessions (isOld, OLD_ENDED_MS), no user archive.
- Rename session: ref SidebarRename.test.ts. MISSING.
- Search/filter: ref filterSessionsByQuery/Archive/Harness/Status/Time. PARTIAL: Palette search only; no filters.
- Sidebar toggle: ref Mod+B and Mod+Shift+B (session sidebar), collapsed rail setting. MISSING in keys; check Sidebar collapse [DATA NEEDED: not found in main.tsx].
- Usage footer, update card: ref UsageFooter.tsx, UpdateRailCard.tsx. MISSING.

## Tabs and panes
- Tab per session: ref features/workspace/model/tabGroups.ts. Ours Tabs.tsx. HAVE.
- Tab groups (rename, ungroup, close group): ref TabGroupMenu.tsx. MISSING.
- Close tab: ref Mod+W (Pane: Close). Ours Ctrl+W in main.tsx. HAVE.
- Reopen closed tab: not found in ref shortcut map. MISSING both. Tab history: ref tabVisitHistory.ts, Back/Forward. MISSING.
- Pinned tabs: ref no tab pin found; Home tab is non-closable in ours (main.tsx). HAVE (ours only).
- Split right: ref Mod+D "Pane: Split Right". Ours Ctrl+\ toggleSplit, Panes.tsx. PARTIAL: two panes max.
- Split down: ref "Pane: Split Down". MISSING.
- Pane focus directions: ref Mod+Alt+Arrows; layout.ts. PARTIAL: ours click focus, left/right only.
- Pane drop/drag to split: ref paneDrop.ts, TitleBarPaneDrop. MISSING.
- Move tab to new window: ref window_transfer.rs. MISSING.
- Workspace snapshot restore: ref workspaceSnapshot.ts. [DATA NEEDED: ours not checked for persistence].

## Worktrees
- List: ref src-tauri worktrees.rs git_worktrees. MISSING (server.mjs has no worktree code).
- Create: ref git_worktree_create, git_orchestration_worktree_create. MISSING.
- Switch: ref SidebarWorktreeSwitcher.tsx, worktreeFocus.ts. MISSING.
- Branch naming and rename: ref git_worktree_rename_branch, NO_BRANCH_LABEL. MISSING.
- Cleanup: ref git_worktree_check_remove, git_worktree_remove, worktree_lifecycle.rs. MISSING.
- Worktree base and settings: ref SettingsView "worktrees", "project-worktrees". MISSING.
- Plan only: CHAT-SURFACE-BRIEF.md phase 3.

## Command palette and search
- Palette: ref "App: Command Palette" Mod+Shift+P, "App: Search" Mod+K, "Go to File" Mod+P, features/search/ui/SearchView.tsx. Ours Palette.tsx Ctrl/Cmd+K, sessions and subagents. PARTIAL: no commands, no files.
- Find in files: ref Mod+Shift+F. MISSING.

## Keyboard shortcuts
Ref map: settings.ts (~L1151-1255, default table), appShortcuts.ts, zoomKeybinding.ts, terminalKeys.ts. Rebindable in settings "keybindings".
Ours (main.tsx L90, Palette.tsx L68): Ctrl+K palette HAVE; Ctrl+W close tab HAVE; Ctrl+Tab and Ctrl+Shift+Tab cycle tabs HAVE; Ctrl+\ split HAVE (ours only). Palette arrows/Enter HAVE.
Ref bindings, each MISSING in ours unless noted:
- Mod+, Settings; Mod+K Search (HAVE as palette); Mod+P Go to File; Mod+Shift+P Command Palette; Mod+Shift+F Find in Files
- Mod+O Open Project; Mod+Shift+N New Window; Quick Composer (global, configurable)
- Mod+B Toggle Sidebar; Mod+Shift+B Session Sidebar; Mod+. Switch Model; Mod+I Toggle Mono; Composer Toggle Workspace
- Mod+Shift+R Reload; Mod+= / Mod+- / Mod+0 zoom
- Mod+T New Tab; Mod+Alt+T Close Others; Mod+Shift+W Close All; Mod+Shift+] / [ next/prev tab (Ctrl+Tab cycle HAVE); Mod+[ / ] back/forward; Mod+9 last tab
- Session: Archive, Stop, Previous, Next, Previous/Next in Current Tab; Project: Previous, Next
- Pane: Close (Mod+W, PARTIAL), Split Right Mod+D, Split Down, Focus Left/Right/Up/Down (Mod+Alt+Arrows)
- Terminal: New Mod+`, New Tab, Toggle Dock Mod+J; Editor: Find Mod+F, Replace Mod+Alt+F
- Custom rebinding UI: MISSING.

## Window management
- Menu bar (File, View, Terminal): ref app/shell/MenuBar.tsx. MISSING.
- Title bar, window controls, status: ref TitleBar.tsx, WindowControls.tsx. MISSING (browser tab). Ours has StatusStrip.tsx. PARTIAL.
- Floating chats: ref mono-chat.html, features/monos/floatingMain.tsx, useFloatingMono.ts. MISSING.
- Quick composer: ref quick-composer.html, features/quick-composer/ (global shortcut, attachments, git popup, model/permission pickers), src-tauri quick_composer/. Ours NewSessionDialog (Sidebar.tsx L144) only in-app. PARTIAL.
- Tray: ref tray.rs. MISSING. New window: ref window.rs, windows.rs. MISSING.

## Settings and appearance
- Settings screens: ref SettingsView.tsx sections general, connections, appearance, keybindings, chat, providers, mcp, skills, monos, inbox, archive, worktrees, mobile-access, remote-machines, update, sounds, notifications, notes. Ours: none; sound.ts exists. MISSING (sounds PARTIAL).
- Theme: ref system/dark/light, accent, hue, saturation, dark lightness, glass/blur, sidebar opacity, interface scale, diff colors, colorblind and high-contrast modes, workspace themes, chat background. Ours: single Library Nook look (NOOK-BRIEF.md) via CSS variables. PARTIAL.
- Zoom/interface scale: ref zoomKeybinding.ts. MISSING.
- Transcript layout, queue vs steer follow-up, composer options: ref SettingsView chat section. MISSING.

## Counts (items marked)
HAVE 7, PARTIAL 14, MISSING 56 (approx; bullets with multiple bindings counted once, shortcut list counted per bullet group).
