# Runs the web live-reload watcher (npm run watch in web\): rebuilds web\dist on change.
# Output is appended to %LOCALAPPDATA%\Canopy\watch.log. Started by the "Canopy Watch" task.
$ErrorActionPreference = 'Stop'
$web = (Resolve-Path (Join-Path $PSScriptRoot '..\web')).Path
$logDir = Join-Path $env:LOCALAPPDATA 'CanopyData'
New-Item -ItemType Directory -Path $logDir -Force | Out-Null
$log = Join-Path $logDir 'watch.log'
Set-Location $web
& npm.cmd run watch *>&1 | Out-File -FilePath $log -Append -Encoding utf8
