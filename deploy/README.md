# Canopy deploy

The app is Canopy. Scheduled task names ("Agent Watch Server", "Agent Watch Tailer", "Agent Watch Watch") and the firewall rule keep the old name.

Windows PowerShell 5.1 scripts. Each task starts at logon through `conhost.exe --headless`, restarts up to 3 times at 1 minute intervals on failure, and has no time limit. Existing tasks are exported to `~/Backups-local/agent-watch-<yyyyMMdd-HHmmss>/task.xml` before replacement. Re-running a script is safe.

## One-command install

```
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install.ps1
```

Checks node, npm and python, builds `web/`, runs `install-server.ps1`, and installs the Claude hooks pointed at `http://localhost:8790`.

## Server machine (server and tailer)

```
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install-server.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install-tailer.ps1
```

The server script also adds the inbound firewall rule "Agent Watch 8790" (TCP 8790, remote LocalSubnet only, Private profile). That step needs an elevated PowerShell. Without elevation the script skips it and prints the exact command to run elevated. The rule is only needed when other machines send events to this one.

## Other machines (tailer only)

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

Removes both tasks and the firewall rule. Rule removal needs elevation; otherwise the script prints the command. Backups are kept. To restore a backed-up task:

```
Register-ScheduledTask -TaskName "Agent Watch Server" -Xml (Get-Content -Raw <backup>\task.xml | Out-String)
```

## Live reload watcher (server machine)

`npm run watch` in `web/` rebuilds `web/dist` when the source changes. The open page reloads when `/api/version` changes.

Start it by hand:

```
cd web
npm run watch
```

Install the logon task (`Agent Watch Watch`, same restart and backup rules as above):

```
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install-watch.ps1
```

Output is appended to `%LOCALAPPDATA%\agent-watch\watch.log`.

Stop it by PID. Find the node process whose command line contains `build.mjs --watch`, then stop that PID. Do not stop node by image name:

```
Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" | Where-Object { $_.CommandLine -like '*build.mjs --watch*' } | Select-Object ProcessId, CommandLine
Stop-Process -Id <ProcessId>
```
