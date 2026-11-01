# Parity: Monos, /operator, automations, notifications, host, mobile

Source: monocode-ref v0.16.0 (paths relative to it), plus `monocode.exe app --help` and `app models.list` (read-only, 2026-11-01). Agent Watch baseline: PRODUCT.md and CHAT-SURFACE-BRIEF.md. Hooks and tailers feed trees; sending to sessions is phase 2, not built.

## Monos
- SOUL.md standing instructions. `crates/monocode-core/src/mono/files.rs`. MISSING: no persistent agent identity.
- `soul.read` / `soul.update {text, expectedHash}`, compare-and-set, the Mono's own chat only. MISSING.
- Per-Mono projects: `"project"` field on sessions, worktrees, folders actions. `src/features/monos/model/monoWorkspace.ts`. MISSING.
- Heartbeat: wake after inactivity (default 30 min; 15/30/60/120), digest of idle sessions (5), changed notes (3), inbox (5), silent unless it reports. `mono/heartbeat.rs` `due`, `digest`. MISSING.
- Starts and monitors sessions: `sessions.start` returns on acceptance; `notifyOnComplete` default true; sessions monitored in one turn report together; stop/archive/delete dismisses the pending report. `monoSessionCompletion.ts`, `monoCompletionBatches`. MISSING. Hooks already show subagent completion on the tree, but nothing reports back into a chat.
- Chat cards: pr, session, choices (1 to 4), habit suggestion. `mono/cards.rs`. MISSING.
- Artifacts (Markdown doc under a reply) and Notes. `artifacts.*`, `notes.*`. MISSING.
- Floating chat, usage-limit handling, rotation. `floatingMono.ts`, `monoUsageLimit.ts`. MISSING.

## Memory
- MEMORY.md capped at 200 lines and 24 KiB, dated lines, optional `until`, oldest moved to `memory/archive.md`, secrets redacted. `mono/memory.rs` `MAX_LINES`, `MAX_BYTES`, `redact`. MISSING.
- `memory.read {topic}`, `memory.search {query, since 7d}`, `memory.add {fact, topic, until}`, `memory.replace {find, fact}` (strikes through), `memory.remove {find}`. MISSING.
- Cross-project memory: one Mono memory spans its assigned projects, with topic files. `monoMemory.ts`. MISSING. The Library Nook vault plays this role for Josh's agents today, outside Agent Watch.

## /operator app access
- Enable: `/operator` at the start of a composer message; command stripped, CLI path and help injected; later turns in the thread keep access, other threads get none; works only during an active turn. `docs/agent-access.md`. MISSING.
- Credential model: CLI bound to the calling thread; help says never print credentials. [DATA NEEDED: where the per-thread credential is minted and checked; `app_access.rs` covers validation and receipts only].
- Request ids: `--request-id`; receipt key `operator-app-receipt:{caller}:{hash(request)}`; input fingerprinted; same id plus identical input is idempotent. `app_access.rs` `receipt_key`, `fingerprint`. MISSING. Unknown fields error (`validate_operator`).
- `models.list {}`: harnesses, models, settings (effort low to ultrathink, fast), permission modes. PARTIAL (model names from transcripts only).
- `sessions.list {}`: id, busy, hasDraft, archived. PARTIAL (live sessions from hooks, no draft or archive state).
- `sessions.read {sessionId, before, limit<=3, maxChars 200-6000}`: text only, cursor `nextBefore`. PARTIAL (tailers read transcripts, no paged API).
- `sessions.send {sessionId, prompt, notifyOnComplete}`: idle only, busy rejected. MISSING.
- `sessions.draft {sessionId, prompt}`: unsent, existing draft kept. MISSING.
- `sessions.start {prompt, harness, model, effort, reveal, workspaceMode, worktreeCwd, worktreeBase, draft, placement right|down, besideSessionId, runtimeMode, notifyOnComplete}`. MISSING (phase 2 plans claude stream-json only).
- `sessions.stop / archive / delete {sessionId}`: cannot target caller, Mono chats, habit runs or orchestration workers. MISSING.
- `worktrees.list`, `worktrees.create {branch, base, existing}`. MISSING.
- `folders.list`, `folders.move {sessionId, folderId | newFolderName}`. MISSING.
- `notes.list/read/write`, `artifacts.list/read/write`, `habits.*`, `chat.card`: see other sections.

## Automations and scheduled tasks
- Habits: hourly (minute), daily, weekdays, weekly (dayOfWeek 0 = Sunday), local HH:MM. No cron syntax. Max 20; grace 2 h, timeout 1 h, approval wait 12 h; each run is a hidden session that posts only when worth saying. `mono/habits.rs` `MAX`, `GRACE_MS`, `TIMEOUT_MS`; `habits.list/add/update/run/remove`; add only after user agreement in chat. MISSING.
- Project automations: triggers time, github, linear, jira, gitlab, azuredevops; run status pending to cancelled; workspace current, worktree, existing; templates. `src/features/automations/model/automations.ts`, `automationEvents.ts`. MISSING.
- Inbox: PRs and issues from providers, seen/unseen tracking, feeds automations and heartbeat. `src/features/inbox/model/inboxNotifications.ts`. MISSING.

## Notifications
- Categories, per-project mute, `enabledAfter`. `src/features/notifications/model/notificationPreferences.ts`. MISSING.
- OS notifications on finish, input needed, Mono posts; sound cues `Finished` and `Input` with a sounds toggle. `crates/monocode-gpui/src/shell/notifications.rs`. MISSING in code; PRODUCT.md records the soft sine reference (7 s, peak 0.148) as intent only.
- Approval toast, dock badge, resource-pressure notice. `approvalToast.ts`, `dockBadge.ts`, `resourcePressure.ts`. PARTIAL: the board shows "waiting on you" from hooks, no toast or sound.

## Host
- `host/cli.ts` commands start, pair, serve, service; port 3774; `--data-dir`, `--port`. `host/server.ts` `createServer` binds 127.0.0.1 only. State in `~/.monocode-host` with owner-only ACLs. PARTIAL: Agent Watch has a Node server on MAIN-PC (8790) and tailers on both PCs, not a session-owning host.
- Auth: `Authorization: Bearer` device token from `pair`, one per desktop, revocable (`engine.store.revokeToken`). MISSING (Agent Watch has no auth).
- Host owns provider processes and the session database; sessions survive desktop close; command ids give receipts so retries never duplicate. `host/engine.ts`, `host/store.ts`. MISSING (phase 2 plan matches the idea).
- Providers: Claude Code, Codex, Cursor, Grok Build, OpenCode, Pi, OMP, fx, Hermes, Antigravity, Devin. `host/providers.ts`. PARTIAL (Claude planned; codex/cursor/grok appear only as wrapper subagents).
- Remote machines over SSH: installs host package, pairs, opens a loopback forward, restores a lost tunnel; Windows uses a per-user Task Scheduler task. `docs/remote-access.md`, `crates/monocode-core/src/remote/ssh.rs`. PARTIAL: both PCs are first-class via hooks; phase 2 plans a second Node server on STREAM-PC; no SSH forward.
- File browse, git branches and worktrees, attachments (20 MiB), 1 MiB remote text edits. `browse.ts`, `git-branches.ts`, `git-worktrees.ts`, `attachments.ts`. MISSING.

## Mobile
- Expo app paired by one-use code (15 min); QUIC with mutual TLS 1.3, desktop identity pinned, keys in OS keyring or SecureStore, devices revocable, per-device project and Mono selection; shows Monos, projects, sessions, transcripts. `mobile/README.md`, `crates/mobile-link/src/{tls,transport}.rs`. MISSING. Nearest path: open the web UI over the LAN (not built, needs auth first).

## What the hooks design already covers
- Reason line: each dispatch states why the worker exists. MonoCode has no equivalent; Agent Watch is ahead.
- Trees: live subagent trees cover the visual side of grouped monitoring, with no report-back. PARTIAL.
- Two-machine view: covers remote visibility without a host or SSH.
- Session list and read: covered for observation only.

## Counts
HAVE 0, PARTIAL 9, MISSING 31 (rows above, excluding the Reason line), 1 [DATA NEEDED].
