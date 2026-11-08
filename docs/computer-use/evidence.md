# Gate 0 source inventory

Read 2026-11-08. Sources below were checked on that date. Claude Code and Codex were run against Cua Driver on Windows through per-process MCP configuration; Canopy integration behavior remains untested.

## Candidate and pin

- Pinned runtime: GitHub release tag `cua-driver-rs-v0.44.0` in `trycua/cua`, published `2026-11-08T14:49:11Z`; GitHub flags it Pre-release. Every `cua-driver-rs` release listed that day carries the Pre-release flag. Source: main integrator Gate 0 spike, 2026-11-08, MAIN-PC Windows 11 Pro 10.0.26300; [release page](https://github.com/trycua/cua/releases/tag/cua-driver-rs-v0.44.0).
- NPM package `@trycua/cua-driver` latest observed version: `0.44.0`; tarball `https://registry.npmjs.org/@trycua/cua-driver/-/cua-driver-0.44.0.tgz`; registry shasum `8c9eb44521bf10d4b59d9ac114f0cf61674ea333` (SHA-1, not SHA256). Command: `npm view @trycua/cua-driver versions dist.tarball dist.shasum`.
- `@trycua/cua-driver-mcp` registry query returned 404. The SDK guide describes an executable separate from the npm package; npm does not bundle that executable. [SDK guide](https://cua.ai/docs/cua-driver/guides/use-the-sdk).

## Artifacts and acquisition

- Release assets include per-OS archives `cua-driver-rs-0.44.0-{darwin-arm64,darwin-x86_64,darwin-universal,linux-x86_64,linux-arm64,windows-x86_64,windows-arm64}.{tar.gz|zip}` and `-binary` variants, each with `.sigstore.json`; `SHA256SUMS` has its own sigstore bundle. Also included: `release-manifest.json`, `install.ps1`, `install.sh`, uninstall scripts, Python wheels for macOS universal2, manylinux x86_64/aarch64, win_amd64 and win_arm64, and npm tarballs for six platform packages. Windows x86_64 binary zip SHA256 is `5df5acb74ed09d7cc60de61bca3bc380abd9718494200d5f1b5c5795ed298e9b`, matching `SHA256SUMS`. It contains `cua-driver.exe`, `cua-driver-uia.exe`, `cua-cursor-theme.exe`, `cua_driver_sdk.dll`, `cua_driver_node_runtime.node`, and `cua_driver_abi.h`. `cua-driver.exe --version` prints `cua-driver 0.44.0`; doctor reports git `ef1e84d6c880` and executable SHA256 `c5f938a1fb6aad783a0f581e0d2cf1e30b6a5542fe2dec6a4ff67b18e7174f01`. Source: main integrator Gate 0 spike, 2026-11-08, MAIN-PC Windows 11 Pro 10.0.26300; [release page](https://github.com/trycua/cua/releases/tag/cua-driver-rs-v0.44.0).
- Driver executable acquisition on Windows: use the GitHub release archive or `install.ps1`; npm platform package does not include the executable. Other OS archives and installers are present in the release assets as listed above. Source: main integrator Gate 0 spike, 2026-11-08, MAIN-PC Windows 11 Pro 10.0.26300; [SDK guide](https://cua.ai/docs/cua-driver/guides/use-the-sdk).
- Registry metadata command above reports tarball and SHA-1 shasum only; it does not report SHA256.

## License and notices

- Repository license is MIT, copyright Cua AI, Inc. 2025; it requires retaining copyright and permission notices. [LICENSE.md](https://raw.githubusercontent.com/trycua/cua/main/LICENSE.md).
- Windows binary archive includes the six files listed above; the Windows x64 npm platform package contains `node-runtime-NOTICE.md` and declares `MIT AND MPL-2.0`. This does not establish all dependency licenses in the other OS release artifacts. Source: main integrator Gate 0 spike, 2026-11-08, MAIN-PC Windows 11 Pro 10.0.26300. [DATA NEEDED: inspect license/notice files inside each non-Windows selected Driver artifact and identify named runtime dependencies and their licenses. No dependency license is inferred from the repository license.]

## Account requirement

- No account, API key, or sign-in was needed for serve, capture, input, or browser control on Windows. Source: main integrator Gate 0 spike, 2026-11-08, MAIN-PC Windows 11 Pro 10.0.26300.
- Sources reviewed: [overview](https://cua.ai/docs/cua-driver), [platform support](https://cua.ai/docs/cua-driver/concepts/platform-support), [SDK guide](https://cua.ai/docs/cua-driver/guides/use-the-sdk). [DATA NEEDED: applicable MCP guide URL and account requirement on non-Windows platforms.]

## Per-process MCP configuration

CLI versions and invocation behavior checked locally on 2026-11-08. Each test used per-process or workspace-scoped configuration; `~/.codex/config.toml` and `~/.claude/settings.json` SHA256 remained unchanged, `~/.claude.json` gained no `mcpServers` entry, and `~/.cursor/mcp.json` remained absent. Source: main integrator Gate 0 spike, 2026-11-08, MAIN-PC Windows 11 Pro 10.0.26300.

| Engine | Per-process configuration | Strict mode | Installed version | Driver test |
|---|---|---|---|---|
| Claude Code | `claude -p "<prompt>" --mcp-config <file.json>`; prompt must precede variadic flag. | `--strict-mcp-config` exists and must not be used. | `2.1.319` | Haiku described screenshot and listed apps; image transport worked. |
| Codex CLI | `codex exec -c mcp_servers.<name>.command="<exe>" -c mcp_servers.<name>.args=["mcp","--socket",<quoted-pipe>] -c mcp_servers.<name>.env={CUA_DRIVER_EMBEDDED="1"}` | No MCP-only strict mode confirmed. `--ignore-user-config` not proposed. | `0.167.0` | gpt-6-luna saw 55 tools, described screenshot and listed apps in 12.5 s; image transport worked. |
| Cursor Agent | Workspace `<workspace>/.cursor/mcp.json` plus `--approve-mcps --trust --workspace <dir>`. | Not established; none used. | `2026.11.05-86047df` | 63 tools visible. Invocation blocked by Cursor PreToolUse AgentWatch curl hook to localhost:8790 (bash eval syntax error); image transport untested, fix before W3. |

Command evidence: `claude --help`, `codex exec --help`, `cursor-agent --help`. Sources: [Claude CLI docs](https://docs.anthropic.com/en/docs/claude-code/cli-reference), [Codex CLI config docs](https://developers.openai.com/codex/config-reference/), [Cursor Agent CLI docs](https://docs.cursor.com/en/cli/overview), [Cursor MCP docs](https://docs.cursor.com/en/context/mcp).

## Runtime, telemetry and Windows host behavior

- No account, API key or sign-in was needed on Windows. Telemetry is enabled by default. First `doctor` run created `~/.cua-driver/.telemetry_id`, `.installation_recorded` and `.release_installed/0.44.0`, and reported `Registration recorded: true`; telemetry was then disabled with `cua-driver telemetry disable`. Canopy must set telemetry policy before first run. Source: main integrator Gate 0 spike, 2026-11-08, MAIN-PC Windows 11 Pro 10.0.26300.
- `cua-driver serve --embedded --socket \\\\.\\pipe\\<private-name>` ran from a scratch folder without install/autostart as signed-in user (Medium integrity, elevated false, UIA true, post_message true). `cua-driver mcp --socket <pipe>` is the per-agent stdio client. Daemon used 53 to 97 MB; `get_desktop_state` at max image dimension 1280 took 135 to 166 ms over three calls. Source: main integrator Gate 0 spike, 2026-11-08, MAIN-PC Windows 11 Pro 10.0.26300.
- Native Notepad behavior: `launch_app` opened scratch file hidden (`SW_SHOWNOACTIVATE`); background `type_text` delivered text and UIA Document value read it back. `ctrl+s` was refused in background and foreground for this XAML target; `invoke_menu ["File","Save"]` was refused (`menu_path_unavailable`). Clicking File then Save MenuItem element tokens worked and saved exact typed value. Tokens are session-label scoped and go stale across reads (`stale_element_token`). Browser isolated-new Chromium launched without touching user profile and ended with session; `get_browser_state` needs pid and window_id; navigate, background `browser_type` and `browser_click` submitted fixture form. Chrome and Edge installed; Firefox not. Source: main integrator Gate 0 spike, 2026-11-08, MAIN-PC Windows 11 Pro 10.0.26300.
- `revoke --all` returned in 764 ms and revoked three scopes, while an in-flight 120-character `type_text` at 150 ms spacing still completed. Afterward all calls on all sessions, including new sessions, were refused with `authorization_suspended` until daemon stopped and restarted on a new pipe. Stop in Canopy must revoke session before interrupting agent; it cannot promise to halt an in-flight input batch; runtime generation restart is the only way to clear revoke-all. On a fresh daemon, `revoke --session g1a` refused that session's next call while session g1b kept working, so per-session revoke isolates one chat without suspending the runtime. Source: main integrator Gate 0 spike, 2026-11-08, MAIN-PC Windows 11 Pro 10.0.26300.
- `get_window_state` on Notepad exposed titles of sibling tabs in the same window, including a credential-like string. Accessibility reads can disclose sibling tabs and documents in the target app, not only target file. Source: main integrator Gate 0 spike, 2026-11-08, MAIN-PC Windows 11 Pro 10.0.26300.

## Runtime, telemetry and Windows host behavior

- Telemetry is enabled by default. First doctor created `~/.cua-driver` telemetry/installation records and reported `Registration recorded: true`; it was disabled with `cua-driver telemetry disable`. Canopy must set telemetry policy before first run. Source: main integrator Gate 0 spike, 2026-11-08, MAIN-PC Windows 11 Pro 10.0.26300.
- Embedded daemon ran from scratch without installation/autostart as signed-in user (Medium integrity, elevated false, UIA and post_message true); per-agent stdio client is `cua-driver mcp --socket <pipe>`. Memory 53â€"97 MB; desktop state at 1280 max dimension took 135â€"166 ms. Source: main integrator Gate 0 spike, 2026-11-08, MAIN-PC Windows 11 Pro 10.0.26300.
- Notepad background text entry was read back through UIA. Ctrl+S was refused in both modes and invoke_menu failed; clicking File then Save element tokens saved the exact value. Tokens go stale across reads. Isolated Chromium browser control submitted the fixture form without touching user profile. Chrome/Edge installed; Firefox absent. Source: main integrator Gate 0 spike, 2026-11-08, MAIN-PC Windows 11 Pro 10.0.26300.
- `revoke --all` returned in 764 ms while in-flight 120-character input completed. It then suspended all calls until daemon restart on a new pipe. Canopy Stop must revoke before interrupting agent; it cannot halt an in-flight batch; runtime generation restart clears revoke-all. Per-session revoke results pending. Source: main integrator Gate 0 spike, 2026-11-08, MAIN-PC Windows 11 Pro 10.0.26300.
- Notepad accessibility state exposed titles of sibling tabs, including a credential-like string. Accessibility reads can expose sibling tabs/documents in the target app. Source: main integrator Gate 0 spike, 2026-11-08, MAIN-PC Windows 11 Pro 10.0.26300.

## Signing, permissions and distribution

- Canopy desktop workflow runs tag verification on Windows, builds Windows and Apple Silicon macOS only, passes Tauri updater signing secrets `TAURI_SIGNING_PRIVATE_KEY` and password to `tauri-action`, creates updater artifacts, then validates `latest.json` and publishes/mirrors the release. No Linux desktop build/package is present. [.github/workflows/desktop.yml](../../.github/workflows/desktop.yml); [tauri.conf.json](../../src-tauri/tauri.conf.json); [check-release.mjs](../../deploy/check-release.mjs).
- Cua SDK documentation says macOS capture/control requires the user-facing app to own permission attribution; Accessibility and Screen Recording permissions are relevant and the app-hosted executable approach avoids attributing the permissions to a detached Node process. [SDK guide](https://cua.ai/docs/cua-driver/guides/use-the-sdk). [DATA NEEDED: exact required entitlements, bundle identity/usage-description settings, and distribution signature/notarization requirements from the Cua docs and selected artifact.] 
- Linux packaging in Canopy desktop workflow: none. Current workflow targets Windows and macOS; release validation expects `windows-x86_64` and `darwin-aarch64`. [.github/workflows/desktop.yml](../../.github/workflows/desktop.yml), [check-release.mjs](../../deploy/check-release.mjs).

## Current adapter image handling

- Claude: `server/claudeAdapter.mjs` maps text blocks and selected tool/thinking blocks; image blocks are not emitted. The `resultText` helper stringifies non-text result entries rather than retaining image payloads. [claudeAdapter.mjs](../../server/claudeAdapter.mjs#L1).
- Codex: `server/codexAdapter.mjs` emits assistant message text and tool event strings; no image observation block is normalized. [codexAdapter.mjs](../../server/codexAdapter.mjs#L1).
- Cursor: `server/cursorAdapter.mjs` filters assistant content to `type === "text"`; image blocks are dropped. Non-string tool results are JSON-stringified. [cursorAdapter.mjs](../../server/cursorAdapter.mjs#L1).

## Unverified

macOS and Linux runtime behavior, permission continuity, non-Windows artifact/license validation, package/signature behavior beyond the verified Windows archive checksums, and every Canopy platform row remain untested. Cursor tool invocation/image transport remains blocked/untested as described above. Canopy integration behavior remains untested.
