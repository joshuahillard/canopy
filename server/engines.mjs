// Finds the agent CLIs (Claude, Codex, Cursor, Grok, Antigravity) on each configured machine and the models each one offers.
// Runs one PowerShell probe per machine: locally, or over ssh for the others. Results are cached on disk.
import fs from "node:fs";
import { spawn, execFile } from "node:child_process";
import { defaultConfig, localName } from "./setup.mjs";
import { platform, makePlatform } from "./platform.mjs";
import { writeAtomic } from "./jsonFile.mjs";

// The local machine plus every other machine that has an ssh target.
export const hostsFrom = (config) => config.machines.filter((m) => m.local || (m.ssh && process.env.CANOPY_STANDALONE !== "1")).map(({ name, local, ssh }) => ({ name, local, ssh }));
const HOSTS = hostsFrom(defaultConfig());

// Cursor bills Claude, GPT and Gemini at API list price, so Canopy only offers its own Composer and Grok models.
const cursorAllowed = (id) => /^(composer|grok|cursor-grok)/i.test(id);

// -CommandType Application gives an npm install's .cmd, never its .ps1, which Node cannot start.
const PROBE = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
$r = [ordered]@{}
$c = Get-Command claude -CommandType Application | Select-Object -First 1
if ($c) { $r.claude = [ordered]@{ path = $c.Source; version = ((& claude --version) | Select-Object -First 1) } }
$c = Get-Command codex -CommandType Application | Select-Object -First 1
if ($c) {
  $models = @()
  try { $j = & codex debug models | Out-String | ConvertFrom-Json; $list = if ($j.models) { $j.models } else { $j }; $models = @($list | Where-Object { $_.visibility -ne 'hide' } | ForEach-Object { [ordered]@{ id = $_.slug; label = $_.display_name; blurb = $_.description } }) } catch {}
  $r.codex = [ordered]@{ path = $c.Source; version = ((& codex --version) | Select-Object -First 1); models = $models }
}
$agent = Join-Path $env:LOCALAPPDATA 'cursor-agent\agent.ps1'
if (Test-Path $agent) {
  Remove-Item Env:MSYSTEM, Env:SHELL
  $lines = & powershell -NoProfile -ExecutionPolicy Bypass -File $agent models
  $models = @($lines | ForEach-Object { if ($_ -match '^\s*([\w.\-]+) - (.+?)\s*$') { [ordered]@{ id = $Matches[1]; label = ($Matches[2] -replace '\s*\(current\)|\s*\(default\)', '' -replace '[^\x20-\x7E]', '' -replace '\s+', ' ').Trim() } } })
  $r.cursor = [ordered]@{ path = $agent; version = ((& powershell -NoProfile -ExecutionPolicy Bypass -File $agent --version) | Select-Object -First 1); models = $models }
}
$c = Get-Command grok -CommandType Application | Select-Object -First 1
if ($c) {
  $models = @((& grok models) | ForEach-Object { if ($_ -match '^\s*[*-]\s+([\w.\-]+)') { [ordered]@{ id = $Matches[1]; label = $Matches[1] } } })
  $r.grok = [ordered]@{ path = $c.Source; version = ((& grok --version) | Select-Object -First 1); models = $models }
}
# agy: a real .exe on PATH (never the extensionless bash shim), then WinGet's Packages folder, then WinGet Links.
$agy = (Get-Command agy -CommandType Application | Where-Object { $_.Source -like '*.exe' } | Select-Object -First 1).Source
if (-not $agy) { $agy = (Get-ChildItem (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages\Google.AntigravityCLI_*\agy.exe') | Select-Object -First 1).FullName }
if (-not $agy) { $l = Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Links\agy.exe'; if (Test-Path $l) { $agy = $l } }
if ($agy) {
  $models = @()
  try { $models = @((& $agy models) | ForEach-Object { if ($_ -match '^([\w.\-]+)\t(.+?)\s*$') { [ordered]@{ id = $Matches[1]; label = $Matches[2] } } }) } catch {}
  $r.antigravity = [ordered]@{ path = $agy; version = ((& $agy --version) | Select-Object -First 1); models = $models }
}
$r | ConvertTo-Json -Depth 6 -Compress
`;

const encoded = Buffer.from(PROBE, "utf16le").toString("base64");

export function probeArgs(host, local = localName()) {
  const ps = ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded];
  return host.local || host.name === local ? ps : ["ssh", ...SSH, "--", host.ssh, ...ps];
}

const execText = (cmd, args, timeoutMs = 30_000, opts = {}) => new Promise((resolve) => {
  execFile(cmd, args, { ...opts, timeout: timeoutMs, maxBuffer: 8 << 20, windowsHide: true }, (err, out) => resolve(err ? null : String(out)));
});

const SSH = ["-o", "ConnectTimeout=6", "-o", "BatchMode=yes"];
const shQuote = (a) => `'${String(a).replace(/'/g, `'\\''`)}'`;

/** A Mac or Linux machine has no PowerShell: its uname picks the POSIX probe, run one command at a time over ssh. */
export async function probeHost(h, { exec = execText, runProbe = run, local = localName(), win = platform.win } = {}) {
  if (h.local || h.name === local) return win ? runProbe(probeArgs(h, local)) : probePosix({ exec });
  const os = firstLine(await exec("ssh", [...SSH, "--", h.ssh, "uname -s"]));
  if (os !== "Darwin" && os !== "Linux") return runProbe(probeArgs(h, local));
  const overSsh = (cmd, args) => exec("ssh", [...SSH, "--", h.ssh, [cmd, ...args].map(shQuote).join(" ")]);
  return probePosix({ exec: overSsh, exists: () => false, plat: makePlatform({ platform: os === "Darwin" ? "darwin" : "linux", exists: () => false }) });
}

const firstLine = (t) => String(t ?? "").split(/\r?\n/).find((l) => l.trim())?.trim() ?? "";

/** Probe for macOS and Linux: plain child processes, same JSON shape as the PowerShell probe. exec(cmd, args) resolves to stdout or null. */
// Every claude on the login PATH or in the usual install folders, with its version, so an update that lands on another install can be named.
export async function claudeInstalls({ exec = execText, plat = platform, exists = fs.existsSync } = {}) {
  const [c, a] = plat.whichAllCommand("claude");
  const found = String(await exec(c, a) ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const paths = [...new Set([...found, ...plat.cliDirs("claude").filter((f) => exists(f))])];
  return Promise.all(paths.map(async (path) => {
    try {
      const [f, args, opts] = plat.runCommand(path, ["--version"]);
      return { path, version: firstLine(await exec(f, args, undefined, opts)) };
    } catch { return { path, version: "" }; }
  }));
}

const semver = (s) => String(s).match(/\d+\.\d+\.\d+/)?.[0].split(".").map(Number);
const newer = (a, b) => { const x = semver(a.version), y = semver(b.version); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };

export async function probePosix({ exec = execText, plat = platform, exists = fs.existsSync } = {}) {
  const where = async (name) => { const [c, a] = plat.whichCommand(name); return firstLine(await exec(c, a)); };
  const r = {};
  // With two installs the login shell may pick the old one while `claude update` updates the other, so run the newest.
  const best = (await claudeInstalls({ exec, plat, exists })).filter((c) => semver(c.version)).reduce((a, c) => (!a || newer(c, a) ? c : a), null);
  if (best) r.claude = best;
  else {
    const claude = await where("claude");
    if (claude) r.claude = { path: claude, version: firstLine(await exec(claude, ["--version"])) };
  }
  const codex = await where("codex");
  if (codex) {
    let models = [];
    try {
      const j = JSON.parse(await exec(codex, ["debug", "models"]));
      models = (j.models ?? j).filter((m) => m.visibility !== "hide").map((m) => ({ id: m.slug, label: m.display_name, blurb: m.description }));
    } catch {}
    r.codex = { path: codex, version: firstLine(await exec(codex, ["--version"])), models };
  }
  const [cursorBin, ...cursorArgs] = plat.cursorCommand();
  const cursor = await where(cursorBin);
  if (cursor) {
    const models = String(await exec(cursor, [...cursorArgs, "models"]) ?? "").split(/\r?\n/).flatMap((l) => {
      const m = /^\s*([\w.\-]+) - (.+?)\s*$/.exec(l);
      return m ? [{ id: m[1], label: m[2].replace(/\s*\(current\)|\s*\(default\)/g, "").replace(/[^\x20-\x7E]/g, "").replace(/\s+/g, " ").trim() }] : [];
    });
    r.cursor = { path: cursor, version: firstLine(await exec(cursor, [...cursorArgs, "--version"])), models };
  }
  const grok = await where("grok");
  if (grok) {
    const models = String(await exec(grok, ["models"]) ?? "").split(/\r?\n/).flatMap((l) => {
      const m = /^\s*[*-]\s+([\w.\-]+)/.exec(l);
      return m ? [{ id: m[1], label: m[1] }] : [];
    });
    r.grok = { path: grok, version: firstLine(await exec(grok, ["--version"])), models };
  }
  const agy = plat.agyPath() ?? await where("agy");
  if (agy) {
    const models = String(await exec(agy, ["models"]) ?? "").split(/\r?\n/).flatMap((l) => {
      const m = /^([\w.\-]+)\t(.+?)\s*$/.exec(l);
      return m ? [{ id: m[1], label: m[2] }] : [];
    });
    r.antigravity = { path: agy, version: firstLine(await exec(agy, ["--version"])), models };
  }
  return JSON.stringify(r);
}

function run([cmd, ...args], timeoutMs = 120_000) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.MSYSTEM;
    delete env.SHELL;
    const child = spawn(cmd, args, { windowsHide: true, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill(); reject(new Error("probe timed out")); }, timeoutMs);
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", () => {
      clearTimeout(timer);
      const line = out.split(/\r?\n/).reverse().find((l) => l.trim().startsWith("{"));
      if (!line) return reject(new Error(err.trim().split(/\r?\n/).pop() || "no probe output"));
      resolve(line);
    });
  });
}

/** Normalize one machine's probe: arrays stay arrays, Cursor keeps only Composer and Grok. */
// The Claude CLI has no model list command, so Canopy offers its family aliases, which always run the newest model.
const CLAUDE_MODELS = [
  { id: "opus", label: "Opus" },
  { id: "fable", label: "Fable" },
  { id: "sonnet", label: "Sonnet" },
  { id: "haiku", label: "Haiku" },
];

export function normalize(raw) {
  const out = {};
  for (const [engine, v] of Object.entries(raw ?? {})) {
    if (!v) continue;
    let models = Array.isArray(v.models) ? v.models : v.models ? [v.models] : [];
    if (engine === "cursor") models = models.filter((m) => cursorAllowed(m.id));
    // Antigravity also lists Claude models; Canopy offers only its Gemini ones, not the orchestrator ids.
    if (engine === "antigravity") models = models.filter((m) => /^gemini-/.test(m.id) && !/orchestrator/.test(m.id));
    if (engine === "claude" && !models.length) models = CLAUDE_MODELS;
    out[engine] = { version: String(v.version ?? "").trim(), ...(v.path ? { path: String(v.path) } : {}), models: models.map((m) => ({ id: m.id, label: m.label || m.id, ...(m.blurb ? { blurb: m.blurb } : {}) })) };
  }
  return out;
}

/** hosts is a list or a function returning one, so config edits apply on the next refresh. */
export function createEngines({ file, hosts = HOSTS, probe = (h) => probeHost(h) } = {}) {
  let data = { updated: null, hosts: {} };
  try { data = JSON.parse(fs.readFileSync(file, "utf8")); } catch {}
  if (!data || typeof data.hosts !== "object" || !data.hosts) data = { updated: null, hosts: {} };
  let running = null;
  let again = null;

  // A call during a probe gets a new probe after it: the running one may have read versions from before an update.
  async function refresh() {
    if (running) return (again ??= running.then(() => { again = null; return refresh(); }));
    running = (async () => {
      const results = await Promise.all((typeof hosts === "function" ? hosts() : hosts).map(async (h) => {
        try { return [h.name, { ok: true, engines: normalize(JSON.parse(await probe(h))) }]; }
        catch (e) { return [h.name, { ok: false, error: e.message, engines: data.hosts[h.name]?.engines ?? {} }]; }
      }));
      data = { updated: new Date().toISOString(), hosts: Object.fromEntries(results) };
      try { writeAtomic(file, JSON.stringify(data)); } catch {}
      return data;
    })().finally(() => { running = null; });
    return running;
  }

  return { get: () => data, refresh, busy: () => !!running };
}
