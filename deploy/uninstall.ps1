# Removes the Canopy tasks, any old Agent Watch tasks, both firewall rules and the Claude hooks. Backups in ~/Backups-local are kept.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File deploy\uninstall.ps1
$ErrorActionPreference = 'Stop'
foreach ($name in 'Canopy Server', 'Canopy Tailer', 'Canopy Watch', 'Agent Watch Server', 'Agent Watch Tailer', 'Agent Watch Watch') {
    $t = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
    if ($t) {
        if ($t.State -eq 'Running') { Stop-ScheduledTask -TaskName $name }
        Unregister-ScheduledTask -TaskName $name -Confirm:$false
        Write-Host "Removed task '$name'."
    } else { Write-Host "Task '$name' not present." }
}
foreach ($ruleName in 'Canopy 8790', 'Agent Watch 8790') {
    $rule = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
    if ($rule) {
        $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
        if ($isAdmin) {
            $rule | Remove-NetFirewallRule
            Write-Host "Removed firewall rule '$ruleName'."
        } else {
            Write-Host "Not elevated: firewall rule kept. Run in an elevated PowerShell:"
            Write-Host "  powershell -NoProfile -Command `"Remove-NetFirewallRule -DisplayName '$ruleName'`""
        }
    } else { Write-Host "Firewall rule '$ruleName' not present." }
}
# Hooks go last, so a missing Python or a broken settings.json cannot keep the tasks and firewall rules in place.
try {
    & python -I (Join-Path $PSScriptRoot '..\tools\install_hooks.py') --remove
    if ($LASTEXITCODE) { throw "exit $LASTEXITCODE" }
} catch {
    Write-Warning "Removing the Claude hooks failed ($_). Fix it, then run: python -I tools\install_hooks.py --remove"
    exit 1
}
