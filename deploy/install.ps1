# One-command Canopy install for this machine: builds the web app, starts the server task, adds the Claude hooks.
# Run from the repo: powershell -NoProfile -ExecutionPolicy Bypass -File deploy\install.ps1
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$url  = 'http://localhost:8790'

function Step($name, [scriptblock]$run) {
    Write-Host "== $name"
    & $run
    if ($LASTEXITCODE) { throw "$name failed (exit $LASTEXITCODE)" }
}

foreach ($tool in 'node', 'npm', 'python') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "$tool is not on PATH. Install Node.js 24 and Python 3.13, then run this again." }
}
Write-Host "node $(node --version), $(python --version)"

Push-Location (Join-Path $repo 'web')
try {
    Step 'Install web packages' { if (Test-Path 'package-lock.json') { npm ci } else { npm install } }
    Step 'Build web app' { npm run build }
} finally { Pop-Location }

Step 'Install server task' { powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'install-server.ps1') }
Step 'Install Claude hooks' { python -I (Join-Path $repo 'tools\install_hooks.py') --url $url }

Write-Host ''
Write-Host "Canopy is running at $url"
