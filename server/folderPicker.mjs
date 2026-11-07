// Opens the system folder window (Finder on macOS, Explorer's folder dialog on Windows) on the PC that runs Canopy.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// The start folder goes in as an argument or env var, never into the script text.
const MAC = [
  "on run argv",
  "activate",
  "try",
  "return POSIX path of (choose folder with prompt \"Choose a folder\" default location (POSIX file (item 1 of argv)))",
  "on error number -128",
  "return \"\"",
  "end try",
  "end run",
];
// The off-screen owner form takes the hidden first show Windows gives a windowsHide process, and keeps the dialog on top.
const WIN = [
  "[Console]::OutputEncoding = [Text.Encoding]::UTF8",
  "Add-Type -AssemblyName System.Windows.Forms",
  "$o = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; StartPosition = 'Manual'; Location = '-32000,-32000'; Size = '1,1' }",
  "$o.Show(); $o.Activate()",
  "$d = New-Object System.Windows.Forms.FolderBrowserDialog",
  "$d.SelectedPath = $env:CANOPY_PICK_START",
  "if ($d.ShowDialog($o) -eq 'OK') { [Console]::Out.Write($d.SelectedPath) }",
].join("; ");

const bad = (status, message) => Object.assign(new Error(message), { status });
const run = (exec, file, args, env) => new Promise((resolve, reject) =>
  exec(file, args, { env: { ...process.env, ...env }, windowsHide: true, maxBuffer: 64_000 }, (err, out) => (err ? reject(err) : resolve(String(out)))));

let open = false;

/** Resolves { path } with the chosen folder, or { path: null } when the window is closed. */
export async function pickFolder(start, { platform = process.platform, exec = execFile } = {}) {
  if (platform !== "darwin" && platform !== "win32") throw bad(501, "No system folder window on this PC.");
  if (open) throw bad(409, "A folder window is already open.");
  const dir = (d) => { try { return fs.statSync(d, { throwIfNoEntry: false })?.isDirectory(); } catch { return false; } };
  const dev = path.join(os.homedir(), "Developer");
  const from = typeof start === "string" && start && dir(start) ? start : dir(dev) ? dev : os.homedir();
  open = true;
  try {
    let out;
    if (platform === "darwin") out = await run(exec, "osascript", [...MAC.flatMap((l) => ["-e", l]), from]);
    else {
      const args = ["-NoProfile", "-STA", "-Command", WIN];
      // PowerShell 7 shows the current Explorer folder dialog; Windows PowerShell 5 falls back to the older tree.
      out = await run(exec, "pwsh", args, { CANOPY_PICK_START: from })
        .catch((err) => (err.code === "ENOENT" ? run(exec, "powershell.exe", args, { CANOPY_PICK_START: from }) : Promise.reject(err)));
    }
    const p = out.trim().replace(/([^:])[\\/]$/, "$1");
    return { path: p || null };
  } finally { open = false; }
}
