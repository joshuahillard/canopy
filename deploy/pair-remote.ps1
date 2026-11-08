# Copies this machine's Canopy hook-header file to another machine so its hooks and tailer pass the LAN token check.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File deploy\pair-remote.ps1 -Target josh@stream-pc
param([Parameter(Mandatory)][string]$Target)
$ErrorActionPreference = 'Stop'
# auth.mjs prints the header file path; it honors CANOPY_SECRETS_DIR and the legacy AgentWatch folder.
$header = (& node (Join-Path $PSScriptRoot '..\server\auth.mjs') hook-header | Select-Object -Last 1)
if (-not $header -or -not (Test-Path $header)) { throw "Missing hook header file ($header)" }
# Windows PowerShell 5.1 strips inner quotes from native arguments, so this remote command uses none.
# Prefer an established CanopyData root, then retain AgentWatch for legacy-only installs.
$remoteName = (ssh $Target 'if exist %LOCALAPPDATA%\CanopyData (echo CanopyData) else if exist %LOCALAPPDATA%\AgentWatch (echo AgentWatch) else (mkdir %LOCALAPPDATA%\CanopyData 2>nul & echo CanopyData)') | Select-Object -Last 1
if ($LASTEXITCODE) { throw "Could not create the folder on $Target" }
$remoteName = "$remoteName".Trim()
if ($remoteName -ne 'AgentWatch') { $remoteName = 'CanopyData' }
scp $header "${Target}:AppData/Local/$remoteName/hook-header"
if ($LASTEXITCODE) { throw "scp to $Target failed" }
Write-Host "Paired $Target. Its hooks and tailer now send the hook token."
