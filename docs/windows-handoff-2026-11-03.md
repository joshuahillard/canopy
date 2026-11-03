# Windows handoff, 2026-11-03

For the agent on MAIN-PC. Branch `canopy-night`, at or after `4e8231b` (named accounts per CLI and model handoff). That work was built and tested on the Mac only. Nothing in it has run on Windows yet.

## 1. Two tests that assume a Windows host

Both pass on Windows and in CI (`desktop.yml` runs `npm test` on `windows-latest`). Both fail on the Mac, so the Mac suite shows 390 pass and 2 fail. The product code is fine. The tests need to stop depending on the host.

- `server/contentProject.test.mjs:51`, "pathsFromTool Bash/PowerShell". The first two asserts call `pathsFromTool` with no options, so they use `process.platform`. On the Mac, `C:/Users/joshb/...` comes back as `/Users/joshb/...`. Fix: pass `{ platform: "win32" }` to those two calls, the way the third assert already does.
- `server/terminal.test.mjs:37`, "attachTerminal pipes data, input, resize; kills on close". It expects `args[0] === "powershell.exe"`, but `attachTerminal` takes the shell from `platform.shell()`, which is `/bin/zsh` on the Mac. Fix: assert `args[0] === platform.shell()`, or let the test pass a shell in.

Done when `npm test` shows 0 failures on both the PC and the Mac.

## 2. Account code to check on Windows

Code: `server/accounts.mjs`, `server/sessions.mjs` (`accountEnv`, `transfer`), `server/connectors/index.mjs`. Test: `server/accounts.test.mjs`.

1. Run `npm test` on the PC. `accounts.test.mjs` has never run on Windows.
2. File links. `linkShared` links each file of `~/.claude` and `~/.codex` into the account folder with `symlinkSync(..., "file")`. Windows refuses file links without Developer Mode or admin, and the code then copies the file. A copy never updates, because `linkShared` skips anything that already exists. So a later change to `settings.json` or `CLAUDE.md` would not reach the extra account. Check which happens on the PC. If it copies, either recopy changed files on each run or use hard links for files.
3. Folder links use `junction`, which needs no admin. Check that `remove` deletes an account without touching `~/.claude`: `lstat().isSymbolicLink()` has to be true for a junction, and `unlinkSync` has to remove it. Do this in a scratch home with `CLAUDE_CONFIG_DIR` and `CANOPY_ACCOUNTS` pointed at temp folders, never the real `~/.claude`.
4. Sign-in. On Windows, Claude keeps its login in `.credentials.json` inside the config folder, and Codex keeps it in `auth.json`. Both are left out of the links, so each account should get its own. Add a second Claude account in Settings > Connections, sign in, and check that the default account is still signed in to the first one.
5. The CLI on Windows is a `.cmd` shim. Check that sign-in and chat runs started with the account `env` still find `claude` and `codex`.
6. Handoff. In an open chat, pick a model from the other CLI. A new chat should open seeded with the old one, and the old one should stop. Do it once Claude to Codex and once Codex to Claude.

## 3. Folder button opens the system folder window

The folder buttons now call `POST /api/fs/pick` (`server/folderPicker.mjs`), which opens the system folder dialog on the PC that runs Canopy. It tries `pwsh` first and falls back to `powershell.exe`. A client on another PC, or any error, falls back to the in-app folder list. On the Mac, only the AppleScript syntax was checked. The Windows script has never run.

7. Click the folder button in the new chat bar, in Settings > Default working folder, in Vault folder, in New project, and in a project's folder field. Check that the dialog opens in front of Canopy, starts in the current folder, and fills the field. Check what happens with no `pwsh` installed. Check that cancel leaves the field as it was, and that a drive root like `C:\` comes back whole.
8. From STREAM-PC pointing at MAIN-PC, the button should show the in-app list and open nothing on MAIN-PC.

## 4. Chat list hides chats nobody typed in

`server/monocodeChats.mjs` reads MonoCode's `monocode.db` read-only with `node:sqlite`. Messages an agent sent carry `appRequestId`, and an automation's chat opens with the automation's prompt. A chat with no other user message is hidden. Chats MonoCode does not know fall back to the prompt rules in `shared/reduce.mjs`.

9. The Windows path is a guess: `%APPDATA%\com.monocode.desktop\monocode.db`. Find the real file on the PC and fix `defaultFile` if it differs. Check that the PC's Node has `node:sqlite` (Node 22.13 or later). Then check that a Mono habit run and a chat opened by Desk stay out of the sidebar, and that a chat shows once you reply in it.

Report back: which of steps 1 to 9 passed, and the exact error for any that failed.
