# Copy this machine's hook token to another Windows PC without exposing it in command output.
# Run: powershell -NoProfile -ExecutionPolicy Bypass -File deploy\pair-remote.ps1 -Target josh@stream-pc
param([Parameter(Mandatory)][string]$Target)
$ErrorActionPreference = 'Stop'
$header = (& node (Join-Path $PSScriptRoot '..\server\auth.mjs') hook-header | Select-Object -Last 1)
if (-not $header -or -not (Test-Path $header)) { throw "Missing hook header file ($header)" }
$headerBase64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($header))
$remoteScript = @'
$ErrorActionPreference = 'Stop'
$bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())
$base = $env:LOCALAPPDATA
$defaults = @((Join-Path $base 'CanopyData'), (Join-Path $base 'AgentWatch'))
if ($env:CANOPY_SECRETS_DIR) { $target = $env:CANOPY_SECRETS_DIR }
elseif ($env:CANOPY_DATA_ROOT) { $target = $env:CANOPY_DATA_ROOT }
elseif (Test-Path $defaults[0]) { $target = $defaults[0] }
elseif (Test-Path $defaults[1]) { $target = $defaults[1] }
else { $target = $defaults[0] }
$destinations = @($target) + @($defaults | Where-Object { (Test-Path $_) -and $_ -ne $target })
foreach ($dir in $destinations) {
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $file = Join-Path $dir 'hook-header'
  if (Test-Path $file) { Copy-Item -LiteralPath $file -Destination ($file + '.bak-' + [guid]::NewGuid().ToString('N')) }
  [IO.File]::WriteAllBytes($file, $bytes)
}
Write-Output $target
'@
$encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($remoteScript))
$headerBase64 | & ssh $Target powershell -NoProfile -NonInteractive -EncodedCommand $encoded | Out-Null
if ($LASTEXITCODE) { throw "Could not pair $Target" }
Write-Host "Paired $Target. Backed up existing hook-header files and synchronized legacy paths."
