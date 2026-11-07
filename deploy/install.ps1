# One-command Canopy setup for this machine, on top of the installed release app (%LOCALAPPDATA%\Canopy):
# starts the server task, adds the Claude hooks and starts the transcript tailer. Nothing is built from a checkout.
# Install the latest release first. Run from the repo: powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install.ps1
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$url  = 'http://localhost:8790'
$serverScript = Join-Path $PSScriptRoot 'install-server.ps1'
$tailerScript = Join-Path $PSScriptRoot 'install-tailer.ps1'
$hooksScript  = Join-Path $repo 'tools\install_hooks.py'

function Step($name, [scriptblock]$run) {
    Write-Host "== $name"
    $global:LASTEXITCODE = 0
    & $run
    if ($LASTEXITCODE) { throw "$name failed (exit $LASTEXITCODE)" }
}

$app = Join-Path $env:LOCALAPPDATA 'Canopy'
if (-not (Test-Path $app)) { throw "Canopy is not installed at $app. Install the latest release, then run this again." }
if (-not (Get-Command python -ErrorAction SilentlyContinue)) { throw "python is not on PATH. Install Python 3.13, then run this again." }
Write-Host "$(python --version)"

Step 'Install server task' { & $serverScript }
Step 'Install Claude hooks' { & python -I $hooksScript --url $url }
Step 'Install transcript tailer' { & $tailerScript -Server $url }

Write-Host ''
Write-Host "Canopy is running at $url"
