# Registers the "Agent Watch Server" scheduled task and the inbound firewall rule. Idempotent.
# Run on MAIN-PC: powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install-server.ps1
$ErrorActionPreference = 'Stop'
$taskName = 'Agent Watch Server'
$ruleName = 'Agent Watch 8790'
$repo     = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$script   = Join-Path $repo 'server\server.mjs'
if (-not (Test-Path $script)) { throw "Missing $script" }

# Step 1: scheduled task
$existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
if ($existing) {
    $base = Join-Path $HOME ('Backups-local\agent-watch-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
    $dir = $base; $i = 1
    while (Test-Path $dir) { $dir = "$base-$i"; $i++ }
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    Export-ScheduledTask -TaskName $taskName | Out-File -FilePath (Join-Path $dir 'agent-watch-server.task.xml') -Encoding Unicode
    Write-Host "Backed up existing task to $dir"
}
$user      = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$action    = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument ('--headless node "' + $script + '"') -WorkingDirectory $repo
$trigger   = New-ScheduledTaskTrigger -AtLogOn -User $user
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings  = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
if ((Get-ScheduledTask -TaskName $taskName).State -eq 'Running') { Stop-ScheduledTask -TaskName $taskName }
Start-ScheduledTask -TaskName $taskName
Write-Host "Task '$taskName' registered and started."

# Step 2: firewall rule (needs elevation)
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($isAdmin) {
    Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue | Remove-NetFirewallRule
    New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8790 `
        -RemoteAddress @('10.0.0.0/24', 'LocalSubnet') -Profile Private | Out-Null
    Write-Host "Firewall rule '$ruleName' created."
} else {
    Write-Host "Not elevated: firewall step skipped. Run this in an elevated PowerShell:"
    Write-Host ('  powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-NetFirewallRule -DisplayName ''{0}'' -ErrorAction SilentlyContinue | Remove-NetFirewallRule; New-NetFirewallRule -DisplayName ''{0}'' -Direction Inbound -Action Allow -Protocol TCP -LocalPort 8790 -RemoteAddress 10.0.0.0/24,LocalSubnet -Profile Private"' -f $ruleName)
}

# Summary
$t = Get-ScheduledTask -TaskName $taskName
Write-Host "Task state: $($t.State)"
$r = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
if ($r) { Write-Host "Firewall rule: $($r.DisplayName) enabled=$($r.Enabled) profile=$($r.Profile)" } else { Write-Host "Firewall rule: not present" }
