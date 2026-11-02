# Runs one Canopy night lane as a chain of fresh Claude sessions: one window per slice, closed when the slice ends.
# Usage: night-supervisor.ps1 -Lane lead|board|dash|qol [-WaitPid <pid of an old /loop session to retire first>]
# Stops when NIGHT-GATE-PASSED exists in the main repo, or when STOP-NIGHT exists there.
param([Parameter(Mandatory)][string]$Lane, [int]$WaitPid = 0)

$main = "$env:USERPROFILE\Documents\Personal\agent-watch"
$dir = if ($Lane -eq 'lead') { $main } else { "$env:USERPROFILE\Documents\Personal\agent-watch-lanes\$Lane" }
$brief = if ($Lane -eq 'lead') { 'CANOPY-NIGHT.md' } else { "NIGHT-LANE-$Lane.md and CANOPY-NIGHT.md" }
$log = "$env:TEMP\canopy-night\supervisor-$Lane.log"
New-Item -ItemType Directory -Force -Path (Split-Path $log) | Out-Null
function Say($m) { Add-Content $log ("{0:HH:mm:ss} {1}" -f (Get-Date), $m) }

# Retire the old /loop session once it marks its slice committed.
if ($WaitPid) {
  $marker = Join-Path $dir ".night-ready-$Lane"
  Say "waiting for $marker before retiring PID $WaitPid"
  while ((Get-Process -Id $WaitPid -ErrorAction SilentlyContinue) -and -not (Test-Path $marker)) { Start-Sleep 20 }
  if (Get-Process -Id $WaitPid -ErrorAction SilentlyContinue) { Stop-Process -Id $WaitPid -Force; Say "retired PID $WaitPid" }
  Remove-Item $marker -ErrorAction SilentlyContinue
}

$n = 0
while (-not (Test-Path "$main\NIGHT-GATE-PASSED") -and -not (Test-Path "$main\STOP-NIGHT")) {
  $n++
  $prompt = "You are fresh night session $n for the $Lane lane. Read $brief in full, including the logs at the bottom. Run exactly ONE iteration as those files describe, then finish: commit, push, append your results to the log, and end your reply. Run every subagent in the foreground (run_in_background false), because this session closes when you finish."
  $cmd = "title Canopy Night $Lane $n & cd /d `"$dir`" & `"$env:USERPROFILE\.local\bin\claude.exe`" -p --model claude-opus-5-5 --permission-mode bypassPermissions `"$prompt`""
  Say "start session $n"
  $t0 = Get-Date
  Start-Process cmd.exe -ArgumentList '/c', $cmd -WorkingDirectory $dir -Wait
  $mins = [math]::Round(((Get-Date) - $t0).TotalMinutes, 1)
  Say "session $n ended after $mins min"
  # A session that dies in under 2 minutes is usually a usage limit or an outage; back off.
  if ($mins -lt 2) { Say 'short session, backing off 10 min'; Start-Sleep 600 } else { Start-Sleep 15 }
}
Say 'gate passed or stop file present; supervisor done'
