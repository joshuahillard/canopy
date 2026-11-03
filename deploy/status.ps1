# Prints task state, last run result, port 8790 listener and /healthz.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File deploy\status.ps1
foreach ($kind in 'Server', 'Tailer') {
    # Old installs may still use the "Agent Watch" task name.
    $name = if (Get-ScheduledTask -TaskName "Canopy $kind" -ErrorAction SilentlyContinue) { "Canopy $kind" } else { "Agent Watch $kind" }
    $t = Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue
    if ($t) {
        $i = Get-ScheduledTaskInfo -TaskName $name
        Write-Host ("{0}: state={1} lastRun={2} lastResult={3}" -f $name, $t.State, $i.LastRunTime, $i.LastTaskResult)
    } else { Write-Host "${name}: not installed" }
}
$listen = Get-NetTCPConnection -LocalPort 8790 -State Listen -ErrorAction SilentlyContinue
if ($listen) { Write-Host "TCP 8790: listening (pid $($listen[0].OwningProcess))" } else { Write-Host "TCP 8790: not listening" }
try {
    $r = Invoke-WebRequest -Uri 'http://localhost:8790/healthz' -UseBasicParsing -TimeoutSec 3
    Write-Host "healthz: $($r.Content)"
} catch { Write-Host "healthz error: $($_.Exception.Message)" }
