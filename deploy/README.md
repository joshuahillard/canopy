# Agent Watch deploy

Windows PowerShell 5.1 scripts. Each task starts at logon through `conhost.exe --headless`, restarts up to 3 times at 1 minute intervals on failure, and has no time limit. Existing tasks are exported to `~/Backups-local/agent-watch-<yyyyMMdd-HHmmss>/task.xml` before replacement. Re-running a script is safe.

## MAIN-PC (server and tailer)

```
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install-server.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install-tailer.ps1
```

The server script also adds the inbound firewall rule "Agent Watch 8790" (TCP 8790, remote 10.0.0.0/24 and LocalSubnet, Private profile). That step needs an elevated PowerShell. Without elevation the script skips it and prints the exact command to run elevated.

## STREAM-PC (tailer only)

```
powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install-tailer.ps1
```

The tailer posts to `http://MAIN-PC:8790`.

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
