---
title: MonoCode parity, providers, settings, remote
aliases: [MonoCode parity, providers, settings, remote]
---
# MonoCode v0.16.0 parity: providers, settings, remote, mobile

Source: Personal/monocode-ref (paths below are relative to it). Ours is Agent Watch, which today observes sessions through hooks (CHAT-SURFACE-BRIEF.md). Marks: HAVE, PARTIAL, MISSING.

## Providers (11 kinds)

Identity: `crates/monocode-core/src/provider/kind.rs` (`Kind`, `Kind::ALL`). CLI probe: `provider/discovery.rs` (`matches`). Spawn args: `provider.rs` around lines 1380-1430. Model catalogs: `catalog.rs`. Docs: `docs/providers.md`.

| Provider | Launch and parse | Mark |
|---|---|---|
| Claude Code | `provider.rs` Kind::Claude arm: `claude --verbose --input-format stream-json --output-format stream-json --include-partial-messages --permission-prompt-tool stdio --permission-mode <mode>` | PARTIAL: we see hook events only; need spawn and stream-json parse |
| Codex | `provider.rs:1391` `codex app-server` (JSON-RPC); per-account `CODEX_HOME`; `catalog.rs:670` `codex_request` | MISSING: app-server client |
| Cursor | `agent` CLI over ACP, `provider/acp.rs` (shared client); `src-tauri/src/cursor_store.rs` | MISSING: ACP client |
| Grok Build | `grok` over ACP, same `acp.rs` | MISSING: reuses ACP client |
| OpenCode | `provider/opencode.rs`, `opencode/client.rs`, `opencode/events.rs` | MISSING, later |
| Antigravity | `agy` over ACP; macOS and Linux only | MISSING, not on Windows |
| Pi, omp | `provider/pi.rs`, `src-tauri/src/pi_usage.rs` | MISSING, later |
| fx, Hermes | generic or ACP path in `provider.rs` (inferred, not confirmed) | MISSING, later |
| Devin | `provider/devin.rs`, `devin/jsonc.rs`, `src-tauri/src/devin_config.rs`, `devin_usage.rs` | MISSING, later |

Shared pieces, all MISSING: attachments `provider/attachments.rs`, slash commands `commands.rs`, compaction `compaction.rs`, rewind `rewind.rs`, follow-ups `follow_up.rs`, questions and approvals `questions.rs`, background tasks `tasks.rs`, parked sessions `parked.rs`, rate limits `limits.rs` and `src-tauri/src/rate_limits.rs`. CLI install and update: `src-tauri/src/harness.rs`, `harness_updates.rs` (`harness_latest_version`, `harness_update`).

## Accounts

`accounts.rs` (`Profile::apply` sets env or home on the child, `Book::list/add/rename`, `supports_profiles`), `accounts/login.rs`, `identity.rs`, `transfer.rs`, `src-tauri/src/account_identity.rs`. Claude Code and Codex only. MISSING. Gap: per-project account choice, isolated config home per profile. Cross-provider thread transfer is `src-tauri/src/provider_session_transfer.rs`, MISSING, low priority.

## Models, effort, permission modes

- Model and effort lists are read from each CLI: `catalog.rs` (`effort`, `reasoningEffort`, `defaultReasoningEffort`, ACP config options). MISSING.
- Access modes: `agent.rs`. Claude maps to `--permission-mode` (FullAccess is `bypassPermissions`, line 84; plan overrides to `plan`). Codex maps to approval policy plus sandbox (`dangerFullAccess`). MISSING. Josh runs full access, so one mapping covers him.
- Session defaults: `desktop_preferences/session_defaults.rs`. MISSING.

## Settings storage

Local store via `store.rs:188` `data_dir`, SQLite schema `store/shared_schema.sql`, tables in `store/*.rs` (managed sessions, metadata, side threads, monos, notes, remote). Preferences: `desktop_preferences.rs`, `workspace_preferences.rs`, `workspace_snapshot.rs`. Resume history: `src-tauri/src/session_store.rs`, `transcript/`. PARTIAL: we persist observed events but no preferences, defaults or resumable managed sessions.

## Remote machines

Design (`docs/remote-access.md`): a host process owns provider processes and the session DB; the desktop reaches it through an SSH loopback forward. Closing the UI does not stop host sessions.
- Host (Node/TypeScript): `host/server.ts`, `engine.ts`, `child-backend.ts` (spawns providers), `providers.ts`, `process.ts`, `workspace.ts`, `browse.ts` (folder browser behind "Open folder on a machine"), `git-worktrees.ts`, `service.ts`, `windows.ts` plus `windows-acl.ps1` (Windows scheduled task), `cli.ts`.
- Desktop: `src-tauri/src/remote.rs`, `remote_ssh.rs`, `remote_bootstrap.sh`/`.ps1`, `ssh_askpass.rs`; core `remote/ssh.rs` (`validate_target`, host-key and password prompts), `remote/protocol.rs`, `store/remote.rs`.
- Bootstrap downloads a versioned host package, verifies checksum, installs the service, pairs a device credential, opens the forward.
- Remote limits: 1 MiB text edits, 20 MiB attachments, no terminals, `@` mentions or skills.
- Mark: MISSING. Josh owns both PCs and sshd works both ways (vault memory, 2026-11-01), so a plain script install replaces the downloader and pairing.

## Mobile

Expo app in `mobile/` (routes in `mobile/src/app`: session, changes, diff, file, projects, mono, settings, models). Features: pairing, live and finished sessions, composer, dictation, question cards, changes and files, notifications. Transport is QUIC with mutual TLS 1.3: `crates/mobile-link` (`transport.rs`, `tls.rs`), desktop side `src-tauri/src/mobile_access.rs`, `mobile_router.rs`, `crates/monocode-core/src/mobile/host.rs`; UDP 38416; pairing code lasts 15 minutes. Approvals still need the desktop. MISSING. Our localhost:8790 board is the nearest thing; defer.

## Updates and crashes

- Updates: `crates/monocode-core/src/app_update/mod.rs`, `install.rs` (Minisign-signed feed, channel `native-preview`); Tauri endpoints empty in `src-tauri/tauri.conf.json`; per-OS configs `tauri.windows.conf.json`, `tauri.stable.conf.json`. MISSING, not needed (we run from the repo).
- Crashes and logs: no reporter found by grep in `src-tauri/src/lib.rs` or core. A failed grep is a coverage gap, not proof. Session errors surface as cards (`mobile/src/features/sessions/sessionError.ts`). PARTIAL: our hooks log; no error cards.

## Counts

26 inventory rows: HAVE 0, PARTIAL 4 (Claude launch, settings storage, crash and log, session errors), MISSING 22.

## Adapters needed first (Claude, Codex, Cursor, Grok Build, two PCs over SSH)

1. Claude Code stream-json adapter, plus FullAccess to `bypassPermissions` and a model list.
2. SSH host pattern: `host/server.ts`, `child-backend.ts`, `workspace.ts`, `browse.ts`, run as a Windows scheduled task on each PC.
3. Codex `app-server` client, with per-profile `CODEX_HOME` if Josh wants two accounts.
4. One ACP client (`provider/acp.rs`) covers Cursor and Grok Build.
Skip: OpenCode, Antigravity, Pi, omp, fx, Hermes, Devin, QUIC mobile, updater.

## Uncertainties

Not read in full: `provider.rs` Cursor and Grok spawn arms, `harness.rs`, mobile native module. Line numbers come from grep and may drift.
