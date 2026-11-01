---
title: Parity sessions and chat
aliases: [Parity sessions and chat]
---
# MonoCode sessions and chat vs Agent Watch (2026-11-01)

Source: monocode-ref v0.16.0. Paths are under `src/` unless noted. Ours: web/src/Chat.tsx, Panes.tsx, main.tsx, server/server.mjs. Our chat is a read-only view of hook and tailer events. The server has only GET endpoints (state, events, stream, stats, lessons, version), spawns nothing and accepts no input. Symbols were found by grep and by reading the spawn and protocol code. The UI components were located but not read line by line.

P = parity mark. H = HAVE, PA = PARTIAL, M = MISSING.

## Process protocol (providers/claude/claude.ts, claudeProtocol.ts under integrations/harness/)

| # | Feature | Where | P | Gap |
|---|---|---|---|---|
| 1 | Claude spawn: stream-json in and out, `--permission-prompt-tool stdio`, `--include-partial-messages`, model, effort, permission mode | `buildClaudeSpawnArgs` | M | No spawn |
| 2 | User turn as stream-json line on stdin | `buildClaudeUserMessage`, `writeJson` | M | No stdin writer |
| 3 | Start and resume: `--resume` only if cwd and account match, else new UUID | `ensureLive`, `resumeByThread` | M | Phase 2 plan only |
| 4 | Init handshake | `isClaudeInitMessage`, `waitForInit` | M | none |
| 5 | Control requests and responses with ids | `buildControlRequest`, `buildControlResponse`, `parseControlResponse` | M | none |
| 6 | Interrupt (control subtype interrupt) and process stop | `cancelClaudeTurn`, `stopClaudeSession` | M | none |
| 7 | Model list from CLI, per-model minimum CLI version | `listModelsFromControlResponse`, `MINIMUM_CLAUDE_*_VERSION` | M | none |
| 8 | Codex: `codex app-server` JSON-RPC (`thread/resume`, `turn/start`, `turn/interrupt`) | providers/codex/codex.ts | M | Phase 3 |
| 9 | Cursor, Grok, OpenCode and other providers | providers/* | M | Phase 3 |
| 10 | Isolated helper spawns (no hooks, no persistence) | `buildClaudeSpawnArgs` isolated flag | M | none |
| 11 | Task lists restored after restart | `restoreClaudeTaskLists` | M | none |
| 12 | Usage-limit events, account switch | `usageLimitFromRateLimitEvent`, model/usageLimit.ts, ui/UsageLimitNotice.tsx | M | none |

## Streaming and rendering (features/sessions/ui/)

| # | Feature | Where | P | Gap |
|---|---|---|---|---|
| 13 | Partial text and thinking deltas | `streamDeltaFromEvent`, `handleStreamEvent` | PA | Caret over hook text, no token stream |
| 14 | Assistant text and reasoning blocks | `assistantTextBlocks`, `assistantThinkingBlocks` | PA | Text yes, no reasoning |
| 15 | Tool call rows with streamed input | `toolStartFromEvent`, `inputJsonDeltaFromEvent` | PA | `ToolRow` from PreToolUse, no streamed input |
| 16 | Tool results | `toolResultsFromUserMessage`, `handleUser` | H | Plain text only |
| 17 | Tool icons and kinds | `toolKindFromName`, model/monocodeToolCall.ts | PA | Icon map `TOOL_ICONS` only |
| 18 | Tool detail on demand | src-tauri/src/tool_detail.rs, useToolDetail.ts | M | none |
| 19 | Inline diffs for edits | ToolDiffPreview.tsx | M | none |
| 20 | Markdown | AgentMarkdown.tsx, streamingMarkdown.ts | M | `whitespace-pre-wrap` text |
| 21 | Highlighted code blocks | HighlightedCodeBlock.tsx | M | none |
| 22 | Images, generated images, local media | GeneratedImage.tsx, DocumentImage.tsx, LocalMedia.tsx | M | none |
| 23 | Link previews | UserLinkPreview.tsx | M | none |
| 24 | Subagent and background task rows | `parseTaskStarted`, `handleAgentLifecycle`, LiveAgentsPreview.tsx | H | `DispatchCard`, `MiniTrail`, tree |
| 25 | Todo and task list | `taskListFromTodos`, TaskListPreview.tsx | PA | Icon only |
| 26 | Plan preview (ExitPlanMode) | `extractExitPlanModePlan`, PlanPreview.tsx | M | none |
| 27 | Transcript find | TranscriptFind.tsx | M | Palette finds sessions only |
| 28 | Measured/virtual long transcripts | TranscriptPool.tsx, useMeasuredHistory.ts | M | Renders all items |
| 29 | Pinned scroll, jump to bottom | useTranscriptAnchor.ts, TranscriptJumpToBottom.tsx | H | `Chat` pinned ref, "Jump to latest" |
| 30 | Select text, quote into draft | TranscriptSelectionMenu.tsx, model/quoteDraft.ts | M | none |
| 31 | Checkpoints and revert | model/checkpoint.ts, src-tauri/src/checkpoint.rs | M | none |
| 32 | Edit last turn and resend | model/editLastTurn.ts | M | none |
| 33 | Retry after failed turn | `turnStatusFromResult`, `handleResult` | M | none |
| 34 | Iteration dividers | ours only (`Divider`) | H | none |

## Permissions and questions

| # | Feature | Where | P | Gap |
|---|---|---|---|---|
| 35 | Permission request parse (`can_use_tool`) | `parseControlRequest`, `handleControlRequest`, `waitApproval` | M | none |
| 36 | Allow and Deny reply, with optionally edited input | `toClaudePermissionResult`, `respondClaudeApproval` | M | No buttons, no reply path |
| 37 | Cancelled request cleanup | `parseControlCancelId` | M | none |
| 38 | Approval toasts | ApprovalToasts.tsx, notifications/model/approvalToast.ts | M | none |
| 39 | AskUserQuestion form | `askUserQuestionAllowInput`, `respondClaudeQuestion`, QuestionForm.tsx | M | none |
| 40 | Permission mode picker | `runtimeModeToPermission`, AccessPicker.tsx | M | none |

## Composer

| # | Feature | Where | P | Gap |
|---|---|---|---|---|
| 41 | Autosizing textarea | Composer.tsx | PA | `Composer` autosizes; Send disabled, Enter blocked |
| 42 | Attachments: paste, drop, picker, max 20 and 20 MB | model/attachments.ts, useFileDrop.ts, AttachmentChip.tsx | M | none |
| 43 | Slash commands and skills, `/compact` | useComposerSkills.ts, model/compact.ts | M | none |
| 44 | @ file mentions | FileMentionPicker.tsx | M | none |
| 45 | MCP server picker | McpServerPicker.tsx | M | none |
| 46 | Model and effort picker | ModelPicker.tsx `ModelControlPills`, `normalizeClaudeCliEffort` | M | Header shows model read-only |
| 47 | Per-session drafts | model/draftCache.ts `setComposerDraft` | M | Text lost on tab switch |
| 48 | Queue message while busy | model/messageQueue.ts, MessageQueue.tsx | M | none |
| 49 | Steer mid-turn | `steerClaudeTurn`, `canSteerQueuedHead` | M | none |
| 50 | Stop button | `cancelClaudeTurn` | M | none |
| 51 | Side question, compact, second opinion, handoff | model/btw.ts, `compactClaudeContext`, secondOpinion.ts, handoff.ts | M | none |

## Sessions, status, notifications, cost

| # | Feature | Where | P | Gap |
|---|---|---|---|---|
| 52 | Session list, folders, filters | model/sessionFolders.ts, sessionFilters.ts | PA | Grouped by project and machine only |
| 53 | Auto title | model/sessionTitle.ts, claudeTitle.ts | PA | `cleanTitle` of first ask |
| 54 | Manual rename | [DATA NEEDED: rename symbol not located] | M | none |
| 55 | Archive and delete | model/sessionRemoval.ts, DeleteSessionDialog.tsx | M | none |
| 56 | Transcript persistence | data/sessionStore.ts, src-tauri/src/session_store.rs | PA | Hook state only |
| 57 | Worktree per session | src-tauri/src/worktrees.rs | M | Phase 3 |
| 58 | Reminders | model/sessionReminders.ts | M | none |
| 59 | Session review (changed files) | SessionReview.tsx | M | Phase 2 plan |
| 60 | Tabs and split panes | workspace feature | H | `Tabs`, `Panes` |
| 61 | Busy state | `noteClaudeTurnStarted`, `finishActiveTurn`, TerminalSpinner.tsx | H | `StatusBadge`, caret, elapsed |
| 62 | Unseen finished and reply counts | hooks/useUnseenFinishedSessions.ts | M | none |
| 63 | Completion and input notifications, mute | notifications/hooks/useInputNotifications.ts, dockBadge.ts | M | none |
| 64 | Context usage meter | model/contextUsage.ts, ContextMeter.tsx | M | none |
| 65 | Cost / rate limits | src-tauri/src/rate_limits.rs; no USD cost in claude.ts (grep `total_cost_usd` empty) | M | Brief lists cost placeholder |
| 66 | Turn error text | `statusTextFromSystem` | PA | Badge only |

## Counts

HAVE 6 (16, 24, 29, 34, 60, 61). PARTIAL 8 (13, 14, 15, 17, 25, 41, 52, 53) plus 56 and 66, so 10. MISSING 50.
