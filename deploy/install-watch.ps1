# Registers the "Canopy Watch" scheduled task (live-reload watcher for web\). Idempotent.
# Run on the machine that hosts Canopy: powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install-watch.ps1
$ErrorActionPreference = 'Stop'
$taskName = 'Canopy Watch'
$repo     = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$script   = Join-Path $repo 'deploy\watch.ps1'
if (-not (Test-Path $script)) { throw "Missing $script" }

# Old installs: remove the task registered under the former product name.
$oldTask = Get-ScheduledTask -TaskName 'Agent Watch Watch' -ErrorAction SilentlyContinue
if ($oldTask) {
    if ($oldTask.State -eq 'Running') { Stop-ScheduledTask -TaskName 'Agent Watch Watch' }
    Unregister-ScheduledTask -TaskName 'Agent Watch Watch' -Confirm:$false
    Write-Host "Removed old task 'Agent Watch Watch'."
}

# Step 1: back up and stop the existing task
$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($existing) {
    $base = Join-Path $HOME ('Backups-local\canopy-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
    $dir = $base; $i = 1
    while (Test-Path $dir) { $dir = "$base-$i"; $i++ }
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    Export-ScheduledTask -TaskName $taskName | Out-File -FilePath (Join-Path $dir 'canopy-watch.task.xml') -Encoding Unicode
    Write-Host "Backed up existing task to $dir"
    # Stop only the watcher process by PID, never by image name.
    $procs = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" |
        Where-Object { $_.CommandLine -like '*build.mjs --watch*' -or ($_.CommandLine -like '*tailwindcss*' -and $_.CommandLine -like '*--watch*') }
    foreach ($p in $procs) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue; Write-Host "Stopped watcher PID $($p.ProcessId)" }
}

# Step 2: scheduled task
$user      = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$action    = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument ('--headless powershell -NoProfile -ExecutionPolicy Bypass -File "' + $script + '"') -WorkingDirectory $repo
$trigger   = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings  = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
Write-Host "Task '$taskName' registered and started."
Write-Host "Task state: $((Get-ScheduledTask -TaskName $taskName).State)"
