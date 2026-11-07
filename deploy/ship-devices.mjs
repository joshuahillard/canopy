// Puts a published release on every Windows PC in canopy.json and proves it, so Josh never checks a device by hand.
// Run after the release is mirrored: node deploy/ship-devices.mjs 0.3.14 [--out <folder for screenshots>] [--only <machine>]
// For each machine: install the release silently, restart the app in the signed-in session, read the installed version,
// and take a screenshot. This PC also pulls, builds and restarts the "Canopy Server" checkout when that task exists.
// Remote machines are reached with the ssh target in canopy.json. macOS machines are reported as skipped.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { platform } from "../server/platform.mjs";
import { configPathFor } from "../server/setup.mjs";

const RELEASES = process.env.CANOPY_UPDATE_REPO || "joshuahillard/canopy-releases";

/** The PowerShell run on each PC. Installs, relaunches through a one-time interactive task, checks and screenshots. */
export function deviceScript(version, setup) {
  return `$ErrorActionPreference = 'Stop'
$exe = Join-Path $env:LOCALAPPDATA 'Canopy\\canopy.exe'
$setup = '${setup.replace(/'/g, "''")}'
if (-not [IO.Path]::IsPathRooted($setup)) { $setup = Join-Path $HOME $setup }
Get-Process canopy -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe } | ForEach-Object { Stop-Process -Id $_.Id -Force }
Start-Process -FilePath $setup -ArgumentList '/S' -Wait
if (-not $setup.StartsWith($env:TEMP)) { Remove-Item $setup -Force -ErrorAction SilentlyContinue }
$installed = (Get-ItemProperty HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*, HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\* -ErrorAction SilentlyContinue | Where-Object DisplayName -eq 'Canopy' | Select-Object -First 1).DisplayVersion
$once = (Get-Date).AddMinutes(5).ToString('HH:mm')
schtasks /create /tn CanopyShipOpen /tr ('"' + $exe + '"') /sc once /st $once /it /f | Out-Null
schtasks /run /tn CanopyShipOpen | Out-Null
Start-Sleep -Seconds 12
schtasks /delete /tn CanopyShipOpen /f | Out-Null
$running = [bool](Get-Process canopy -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe })
$shot = Join-Path $env:TEMP ('canopy-ship-' + $env:COMPUTERNAME + '.png')
$shooter = Join-Path $env:TEMP 'canopy-ship-shot.ps1'
@'
# Only the Canopy window, wherever it is and whatever covers it, so nothing else on the screen is captured.
Add-Type -AssemblyName System.Drawing
Add-Type -Name D -Namespace W -MemberDefinition @"
[DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
[DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
[DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
public struct RECT { public int L, T, R, B; }
"@
[W.D]::SetProcessDPIAware() | Out-Null
$exe = Join-Path $env:LOCALAPPDATA 'Canopy\canopy.exe'
for ($n = 0; $n -lt 20; $n++) {
  $p = Get-Process canopy -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1
  if ($p) { break }
  Start-Sleep -Milliseconds 500
}
$r = New-Object W.D+RECT
[W.D]::GetWindowRect($p.MainWindowHandle, [ref]$r) | Out-Null
$bmp = New-Object System.Drawing.Bitmap ($r.R - $r.L), ($r.B - $r.T)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$dc = $g.GetHdc()
[W.D]::PrintWindow($p.MainWindowHandle, $dc, 2) | Out-Null
$g.ReleaseHdc($dc)
$bmp.Save((Join-Path $env:TEMP ('canopy-ship-' + $env:COMPUTERNAME + '.png')))
'@ | Set-Content -Encoding UTF8 $shooter
Remove-Item $shot -Force -ErrorAction SilentlyContinue
schtasks /create /tn CanopyShipShot /tr ('conhost.exe --headless powershell -NoProfile -ExecutionPolicy Bypass -File "' + $shooter + '"') /sc once /st $once /it /f | Out-Null
schtasks /run /tn CanopyShipShot | Out-Null
for ($n = 0; $n -lt 20 -and -not (Test-Path $shot); $n++) { Start-Sleep -Milliseconds 500 }
schtasks /delete /tn CanopyShipShot /f | Out-Null
Remove-Item $shooter -Force -ErrorAction SilentlyContinue
[pscustomobject]@{ host = $env:COMPUTERNAME; installed = $installed; running = $running; shot = $(if (Test-Path $shot) { $shot } else { '' }) } | ConvertTo-Json -Compress
`;
}

/** Machines to update: the local one plus every machine with an ssh target. */
export function targets(config) {
  return config.machines.filter((m) => m.local || m.ssh).map((m) => ({ name: m.name, local: !!m.local, ssh: m.ssh ? m.ssh.replace(/^[^@]*@/, "").toLowerCase() : null }));
}

const run = (file, args, opts = {}) => execFileSync(file, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts }).trim();
const PS = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass"];
const ps = (command) => run("powershell.exe", [...PS, "-Command", command]);

function lastJson(text) {
  const line = text.split(/\r?\n/).reverse().find((l) => l.trim().startsWith("{"));
  return line ? JSON.parse(line) : null;
}

function updateServerCheckout() {
  const dir = ps("(Get-ScheduledTask -TaskName 'Canopy Server' -ErrorAction SilentlyContinue).Actions.WorkingDirectory");
  if (!dir) return { skipped: "no Canopy Server task" };
  run("git", ["-C", dir, "pull", "--ff-only", "-q"]);
  const [file, args, opts] = platform.runCommand("npm.cmd", ["--prefix", path.join(dir, "web"), "run", "build"]);
  run(file, args, opts);
  return { checkout: dir, head: run("git", ["-C", dir, "describe", "--tags", "--always"]), health: ps(`& '${path.join(dir, "deploy", "restart-server.ps1")}'`) };
}

export function main(argv = process.argv.slice(2)) {
  const version = (argv[0] || "").replace(/^v/, "");
  if (!/^\d+\.\d+\.\d+$/.test(version)) { console.error("usage: node deploy/ship-devices.mjs <version> [--out <folder>] [--only <machine>]"); process.exit(1); }
  if (!platform.win) { console.error("ship-devices drives Windows PCs and runs from one. Run it on MAIN-PC."); process.exit(1); }
  const outAt = argv.indexOf("--out");
  const out = outAt > 0 ? argv[outAt + 1] : fs.mkdtempSync(path.join(os.tmpdir(), "canopy-ship-"));
  fs.mkdirSync(out, { recursive: true });
  const config = JSON.parse(fs.readFileSync(configPathFor(platform.dataPath("events")), "utf8"));
  const file = `Canopy_${version}_x64-setup.exe`;
  const dl = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-ship-dl-"));
  run("gh", ["release", "download", `v${version}`, "-R", RELEASES, "-p", file, "-D", dl]);
  const setup = path.join(dl, file);

  const results = [];
  const onlyAt = argv.indexOf("--only");
  const only = onlyAt > 0 ? argv[onlyAt + 1].toUpperCase() : null;
  for (const t of targets(config).filter((x) => !only || x.name === only)) {
    const r = { name: t.name, ok: false };
    try {
      // The script goes over as a file: an encoded command this long passes the Windows command line limit through ssh.
      const script = path.join(dl, "ship-device.ps1");
      // A byte order mark makes Windows PowerShell 5.1 read the file as UTF-8.
      fs.writeFileSync(script, "﻿" + deviceScript(version, t.local ? setup : file));
      const remote = (cmd) => run("ssh", ["-o", "BatchMode=yes", t.ssh, cmd], { timeout: 300_000 });
      if (t.local) {
        r.server = updateServerCheckout();
        Object.assign(r, lastJson(run("powershell.exe", [...PS, "-File", script], { timeout: 300_000 })));
      } else {
        run("scp", ["-q", "-o", "BatchMode=yes", setup, script, `${t.ssh}:`], { timeout: 300_000 });
        Object.assign(r, lastJson(remote(`powershell.exe ${PS.join(" ")} -File ship-device.ps1 & del ship-device.ps1`)));
      }
      if (r.shot) {
        const dest = path.join(out, `canopy-${t.name}.png`);
        if (t.local) fs.renameSync(r.shot, dest);
        else { run("scp", ["-q", "-o", "BatchMode=yes", `${t.ssh}:${r.shot.replace(/\\/g, "/")}`, dest]); remote(`del "${r.shot}"`); }
        r.shot = dest;
      }
      r.ok = r.installed === version && r.running === true;
    } catch (e) { r.error = String(e.stderr || e.message).trim().split(/\r?\n/).slice(-3).join(" "); }
    results.push(r);
  }
  fs.rmSync(dl, { recursive: true, force: true });
  for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"} ${r.name}: installed ${r.installed ?? "?"}, running ${r.running ?? "?"}${r.shot ? `, screenshot ${r.shot}` : ""}${r.error ? `, error ${r.error}` : ""}`);
  console.log(JSON.stringify(results));
  if (!results.every((r) => r.ok)) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
