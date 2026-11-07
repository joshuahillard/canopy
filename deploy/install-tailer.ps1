# Registers the "Canopy Tailer" scheduled task. Idempotent. Works on any machine.
# Runs the installed app's bundled tailer (%LOCALAPPDATA%\Canopy\tailer\tailer.py), never a git checkout.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File install-tailer.ps1 [-Server http://OTHER-PC:8790] [-DryRun] [-Source <dev checkout>]
param([string]$Server = 'http://localhost:8790', [string]$Source, [switch]$DryRun)
$ErrorActionPreference = 'Stop'
$taskName = 'Canopy Tailer'
function New-BackupDir {
    $base = Join-Path $HOME ('Backups-local\canopy-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
    $dir = $base; $i = 1
    while (Test-Path $dir) { $dir = "$base-$i"; $i++ }
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    return $dir
}

# Releases only: run the installed app's copy. -Source is for a dev checkout on another port (not the 8790 production
# server); never use it on the machine's production install.
$app = Join-Path $env:LOCALAPPDATA 'Canopy'
if ($Source) {
    $root = (Resolve-Path $Source).Path
} else {
    $root = $app
    if (-not (Test-Path $app)) { throw "Canopy is not installed at $app. Install the latest release, then run this again." }
}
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
    $dir = New-BackupDir
    Export-ScheduledTask -TaskName $taskName | Out-File -FilePath (Join-Path $dir 'canopy-tailer.task.xml') -Encoding Unicode
    Write-Host "Backed up existing task to $dir"
}

# Releases only: the watcher is retired. Back up its task XML, then unregister it.
# A running watcher process is not killed here; it ends at the next logon or log off.
$watch = Get-ScheduledTask -TaskName 'Canopy Watch' -ErrorAction SilentlyContinue
if ($watch) {
    $dir = New-BackupDir
    Export-ScheduledTask -TaskName 'Canopy Watch' | Out-File -FilePath (Join-Path $dir 'canopy-watch.task.xml') -Encoding Unicode
    Write-Host "Backed up task 'Canopy Watch' to $dir"
    if ($watch.State -eq 'Running') { Stop-ScheduledTask -TaskName 'Canopy Watch' }
    Unregister-ScheduledTask -TaskName 'Canopy Watch' -Confirm:$false
    Write-Host "Removed task 'Canopy Watch'. A watcher process that is still running ends at the next logon or log off."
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
