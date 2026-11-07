# Registers the "Canopy Tailer" scheduled task. Idempotent. Works on any machine.
# Runs the installed app's bundled tailer (%LOCALAPPDATA%\Canopy\tailer\tailer.py), never a git checkout.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File install-tailer.ps1 [-Server http://OTHER-PC:8790] [-DryRun]
param([string]$Server = 'http://localhost:8790', [switch]$DryRun)
$ErrorActionPreference = 'Stop'
$taskName = 'Canopy Tailer'
# Releases only: the task runs the installed app's copy, never a checkout.
$root = Join-Path $env:LOCALAPPDATA 'Canopy'
if (-not (Test-Path $root)) { throw "Canopy is not installed at $root. Install the latest release, then run this again." }
$script = Join-Path $root 'tailer\tailer.py'
if (-not (Test-Path $script)) { throw "Missing $script" }

if ($DryRun) {
    Write-Host "Dry run. Nothing changed."
    Write-Host "Script:      $script"
    Write-Host "Working dir: $root"
    Write-Host "Command:     conhost.exe --headless python -I `"$script`" --url $Server"
    exit 0
}

# Old installs: remove the task registered under the former product name.
$oldTask = Get-ScheduledTask -TaskName 'Agent Watch Tailer' -ErrorAction SilentlyContinue
if ($oldTask) {
    if ($oldTask.State -eq 'Running') { Stop-ScheduledTask -TaskName 'Agent Watch Tailer' }
    Unregister-ScheduledTask -TaskName 'Agent Watch Tailer' -Confirm:$false
    Write-Host "Removed old task 'Agent Watch Tailer'."
}

$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($existing) {
    $base = Join-Path $HOME ('Backups-local\canopy-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
    $dir = $base; $i = 1
    while (Test-Path $dir) { $dir = "$base-$i"; $i++ }
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    Export-ScheduledTask -TaskName $taskName | Out-File -FilePath (Join-Path $dir 'canopy-tailer.task.xml') -Encoding Unicode
    Write-Host "Backed up existing task to $dir"
}

$user      = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$action    = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument ('--headless python -I "' + $script + '" --url ' + $Server) -WorkingDirectory $root
$trigger   = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings  = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
if ((Get-ScheduledTask -TaskName $taskName).State -eq 'Running') { Stop-ScheduledTask -TaskName $taskName }
Start-ScheduledTask -TaskName $taskName
Write-Host "Task '$taskName' registered and started."
Write-Host "Task state: $((Get-ScheduledTask -TaskName $taskName).State)"
