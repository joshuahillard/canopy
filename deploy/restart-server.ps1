# Restarts only the Canopy server: kills the process listening on 8790, then runs the task.
# Never use taskkill /IM node.exe here; MonoCode and Claude sessions run on node too.
$port = 8790
$conn = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($conn) { Stop-Process -Id $conn.OwningProcess -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 500 }
# Old installs may still have the former task name.
$task = if (Get-ScheduledTask -TaskName "Canopy Server" -ErrorAction SilentlyContinue) { "Canopy Server" } else { "Agent Watch Server" }
schtasks /Run /TN $task | Out-Null
Start-Sleep -Seconds 3
try { (Invoke-WebRequest -UseBasicParsing "http://localhost:$port/healthz").Content } catch { "healthz failed: $($_.Exception.Message)" }
