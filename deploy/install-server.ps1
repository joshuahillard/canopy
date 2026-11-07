# Registers the "Canopy Server" scheduled task and the inbound firewall rule. Idempotent.
# Runs the installed app's bundled server (%LOCALAPPDATA%\Canopy\server\server.mjs), never a git checkout.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File install-server.ps1 [-DryRun] [-Source <dev checkout>]
param([string]$Source, [switch]$DryRun)
$ErrorActionPreference = 'Stop'
$taskName = 'Canopy Server'
$ruleName = 'Canopy 8790'
$oldRuleName = 'Agent Watch 8790'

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
$script = Join-Path $root 'server\server.mjs'
if (-not (Test-Path $script)) { throw "Missing $script" }

if ($DryRun) {
    Write-Host "Dry run. Nothing changed."
    Write-Host "Script:      $script"
    Write-Host "Working dir: $root"
    Write-Host "Command:     conhost.exe --headless node `"$script`""
    exit 0
}

# Old installs: remove the task registered under the former product name.
$oldTask = Get-ScheduledTask -TaskName 'Agent Watch Server' -ErrorAction SilentlyContinue
if ($oldTask) {
    if ($oldTask.State -eq 'Running') { Stop-ScheduledTask -TaskName 'Agent Watch Server' }
    Unregister-ScheduledTask -TaskName 'Agent Watch Server' -Confirm:$false
    Write-Host "Removed old task 'Agent Watch Server'."
}

# Step 1: scheduled task
$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($existing) {
    $dir = New-BackupDir
    Export-ScheduledTask -TaskName $taskName | Out-File -FilePath (Join-Path $dir 'canopy-server.task.xml') -Encoding Unicode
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
$action    = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument ('--headless node "' + $script + '"') -WorkingDirectory $root
$trigger   = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings  = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
if ((Get-ScheduledTask -TaskName $taskName).State -eq 'Running') { Stop-ScheduledTask -TaskName $taskName }
Start-ScheduledTask -TaskName $taskName
Write-Host "Task '$taskName' registered and started."

# Step 2: firewall rule (needs elevation)
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($isAdmin) {
    # Old installs: drop the rule under the former name.
    Get-NetFirewallRule -DisplayName $oldRuleName -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8790 `
        -RemoteAddress LocalSubnet -Profile Private | Out-Null
    Write-Host "Firewall rule '$ruleName' created."
} else {
    Write-Host "Not elevated: firewall step skipped. Run this in an elevated PowerShell:"
    Write-Host ('  powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-NetFirewallRule -DisplayName ''{0}'' -ErrorAction SilentlyContinue | Remove-NetFirewallRule; New-NetFirewallRule -DisplayName ''{0}'' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8790 -RemoteAddress LocalSubnet -Profile Private"' -f $ruleName)
}

# Summary
$t = Get-ScheduledTask -TaskName $taskName
Write-Host "Task state: $($t.State)"
$r = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
if ($r) { Write-Host "Firewall rule: $($r.DisplayName) enabled=$($r.Enabled) profile=$($r.Profile)" } else { Write-Host "Firewall rule: not present" }
