# Canopy deploy

The app is Canopy. Scheduled tasks are "Canopy Server" and "Canopy Tailer"; the retired "Canopy Watch" task is removed on install; the firewall rule is "Canopy 8790". Installing again removes tasks and the rule that exist under the old "Agent Watch" names.

Windows PowerShell 5.1 scripts. Each task starts at logon through `conhost.exe --headless`, restarts up to 3 times at 1 minute intervals on failure, and has no time limit. Existing tasks are exported to `~/Backups-local/canopy-<yyyyMMdd-HHmmss>/task.xml` before replacement. Re-running a script is safe.

## One-command install

```
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install.ps1
```

Requires the installed Canopy app. Checks node, npm and python, builds `web/`, runs `install-server.ps1`, and installs the Claude hooks pointed at `http://localhost:8790`.

## Server machine (server and tailer)

```
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install-server.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install-tailer.ps1
```

The server script also adds the inbound firewall rule "Canopy 8790" (TCP 8790, remote LocalSubnet only, Private profile). That step needs an elevated PowerShell. Without elevation the script skips it and prints the exact command to run elevated. The rule is only needed when other machines send events to this one.

## Other machines (tailer only)

Install the Canopy app first; the tailer script fails without it.

```
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install-tailer.ps1 -Server http://<SERVER-NAME>:8790
```

`-Server` defaults to `http://localhost:8790`. Install the hooks on that machine with `python -I tools/install_hooks.py --url http://<SERVER-NAME>:8790`.

## Check

```
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\status.ps1
```

Shows both tasks' state and last result, whether TCP 8790 is listening, and the `/healthz` body.

## Undo

```
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\uninstall.ps1
```

Removes the Canopy tasks and firewall rule, plus any old "Agent Watch" ones. Rule removal needs elevation; otherwise the script prints the command. Backups are kept. To restore a backed-up task:

```
Register-ScheduledTask -TaskName "Canopy Server" -Xml (Get-Content -Raw <backup>\task.xml | Out-String)
```

## Releases only

Every machine runs the installed Canopy app and the server bundled in it. A release tag updates every machine through the app's updater. The app checks for an update at start and installs it without a click. After an update, the app restarts the local server when its `/healthz` "version" differs from the app version. On Windows it runs `schtasks /End` then `/Run` on "Canopy Server". On macOS it runs `launchctl kickstart -k gui/<uid>/com.canopy.server`. Otherwise it respawns the bundled server. The app never restarts a remote server on another PC.

The Windows tasks run `%LOCALAPPDATA%\Canopy\server\server.mjs` and `%LOCALAPPDATA%\Canopy	ailer	ailer.py` (the tailer is bundled). Data stays where it was (`platform.dataPath`).

`install.ps1`, `install-server.ps1` and `install-tailer.ps1` fail when the app is not installed. `-DryRun` prints what they would register. `-Source <checkout>` points the tasks at a checkout and is for development only.

## Development

Lanes test on a dev server from their worktree: `PORT=8792 node server/server.mjs` with a scratch `CANOPY_DATA_ROOT`. Never use port 8790; it belongs to the installed release. The dev server on 8792 replaces the old live reload watcher (`install-watch.ps1` is retired).

## LAN token

Requests from other machines must prove a secret. Loopback requests need nothing. On first use the server creates two files in `%LOCALAPPDATA%\CanopyData` (override with `CANOPY_SECRETS_DIR`; an existing `%LOCALAPPDATA%\AgentWatch` folder keeps being used), never overwriting existing ones:

- `access-token`: lets a browser or the desktop app on another machine use the app and API.
- `hook-header`: one line, `X-Canopy-Hook-Token: <token>`. Hooks (curl `-H @file`) and the tailer send it on `POST /hooks/*`. It grants nothing else.

Without a token, a remote `GET /healthz` returns only `{"ok":true}`.

Open the app from another machine once with the access link, which sets a one-year cookie:

```
node server/auth.mjs link
```

Pair a machine so its hooks and tailer pass the check (copies `hook-header` over ssh, prints no token):

```
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\pair-remote.ps1 -Target josh@stream-pc
```

`node server/auth.mjs hook-header` prints the hook-header path.

## Mac and Linux

```
bash deploy/install.sh
bash deploy/uninstall.sh
```

`install.sh` checks node 24+, npm and python3, builds `web/`, installs the hooks, and on macOS writes the login items `com.canopy.server` and `com.canopy.tailer` to `~/Library/LaunchAgents` (logs in `~/Library/Logs/Canopy/`). On Linux it prints the commands to run. `uninstall.sh` removes the login items and the hooks. Re-running either is safe.
