# Copies this machine's Canopy hook-header file to another machine so its hooks and tailer pass the LAN token check.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File deploy\pair-remote.ps1 -Target josh@stream-pc
param([Parameter(Mandatory)][string]$Target)
$ErrorActionPreference = 'Stop'
$dir = if ($env:CANOPY_SECRETS_DIR) { $env:CANOPY_SECRETS_DIR } else { Join-Path $env:LOCALAPPDATA 'AgentWatch' }
$header = Join-Path $dir 'hook-header'
if (-not (Test-Path $header)) {
    & node (Join-Path $PSScriptRoot '..\server\auth.mjs') hook-header | Out-Null
    if (-not (Test-Path $header)) { throw "Missing $header" }
}
ssh $Target 'powershell -NoProfile -Command "New-Item -ItemType Directory -Force -Path (Join-Path $env:LOCALAPPDATA ''AgentWatch'') | Out-Null"'
if ($LASTEXITCODE) { throw "Could not create the folder on $Target" }
scp $header "${Target}:AppData/Local/AgentWatch/hook-header"
if ($LASTEXITCODE) { throw "scp to $Target failed" }
Write-Host "Paired $Target. Its hooks and tailer now send the hook token."
