# Registers the "Agent Watch Tailer" scheduled task. Idempotent. Works on any machine.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install-tailer.ps1 [-Server http://OTHER-PC:8790]
param([string]$Server = 'http://localhost:8790')
$ErrorActionPreference = 'Stop'
$taskName = 'Agent Watch Tailer'
$repo     = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$script   = Join-Path $repo 'tailer\tailer.py'
if (-not (Test-Path $script)) { throw "Missing $script" }

$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($existing) {
    $base = Join-Path $HOME ('Backups-local\agent-watch-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
    $dir = $base; $i = 1
    while (Test-Path $dir) { $dir = "$base-$i"; $i++ }
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    Export-ScheduledTask -TaskName $taskName | Out-File -FilePath (Join-Path $dir 'agent-watch-tailer.task.xml') -Encoding Unicode
    Write-Host "Backed up existing task to $dir"
}
$user      = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$action    = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument ('--headless python -I "' + $script + '" --url ' + $Server) -WorkingDirectory $repo
$trigger   = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings  = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
if ((Get-ScheduledTask -TaskName $taskName).State -eq 'Running') { Stop-ScheduledTask -TaskName $taskName }
Start-ScheduledTask -TaskName $taskName
Write-Host "Task '$taskName' registered and started."
Write-Host "Task state: $((Get-ScheduledTask -TaskName $taskName).State)"
