// Canopy's own config (canopy.json): who the user is and which machines send events.
import { claudeHome } from "./homes.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { writeAtomic } from "./jsonFile.mjs";
import { platform, envVar } from "./platform.mjs";
import { execFile } from "node:child_process";

const ENGINE_IDS = ["claude", "codex", "cursor", "grok", "antigravity"];

export const configPathFor = (dataDir) => process.env.CANOPY_CONFIG ?? path.join(dataDir, "..", "canopy.json");

export const localName = () => platform.machineName;

export function defaultConfig() {
  return {
    version: 1,
    user: os.userInfo().username,
    setupDone: false,
    machines: [{ name: localName(), label: os.hostname(), local: true }],
    correctionsQueue: null,
    // "agent-watch" is the folder name in old checkouts.
    contentNames: { "canopy": "Canopy", "agent-watch": "Canopy" },
  };
}

const bad = (message) => Object.assign(new Error(message), { status: 400 });
const optStr = (v) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
// user@host or host, no leading dash anywhere ssh could read as an option.
const SSH_TARGET = /^(?:[A-Za-z0-9._][A-Za-z0-9._-]*@)?[A-Za-z0-9._][A-Za-z0-9._-]*$/;

function cleanMachines(list) {
  if (!Array.isArray(list) || !list.length) throw bad("machines must be a non-empty list.");
  const seen = new Set();
  const out = list.map((m) => {
    // The local machine is always this server's own computer name; hooks send it as X-Agent-Host.
    const name = m?.local === true ? localName() : optStr(m?.name)?.toUpperCase();
    if (!name) throw bad("Every machine needs a name.");
    if (seen.has(name)) throw bad(`Machine ${name} is listed twice.`);
    seen.add(name);
    const ip = optStr(m.ip), ssh = optStr(m.ssh), home = optStr(m.home);
    if (ssh && !SSH_TARGET.test(ssh)) throw bad(`ssh for ${name} must be user@host or host, using letters, digits, dot, dash and underscore.`);
    return { name, label: optStr(m.label) ?? name, local: m.local === true, ...(ip ? { ip } : {}), ...(ssh ? { ssh } : {}), ...(home ? { home } : {}) };
  });
  if (out.filter((m) => m.local).length !== 1) throw bad("Exactly one machine must be the local machine.");
  return out;
}

const plain = (v) => v && typeof v === "object" && !Array.isArray(v);
// { connectorId: { setting: string | number | boolean } }, capped so canopy.json stays small.
function cleanIntegrations(v) {
  if (!plain(v)) throw bad("integrations must map connector ids to settings.");
  const ids = Object.entries(v);
  if (ids.length > 50 || JSON.stringify(v).length > 20_000) throw bad("integrations is too large.");
  for (const [id, cfg] of ids) {
    if (!optStr(id) || !plain(cfg) || !Object.values(cfg).every((x) => ["string", "number", "boolean"].includes(typeof x))) throw bad(`integrations.${id} must be a list of text, number or true/false settings.`);
  }
  return v;
}

/** Applies a partial update to a config. Throws { status: 400 } on invalid input. */
export function applySetup(config, patch) {
  const next = { ...config };
  if ("user" in patch) {
    if (typeof patch.user !== "string" || !patch.user.trim()) throw bad("user must be a non-empty string.");
    next.user = patch.user.trim();
  }
  if ("setupDone" in patch) {
    if (typeof patch.setupDone !== "boolean") throw bad("setupDone must be true or false.");
    next.setupDone = patch.setupDone;
  }
  if ("machines" in patch) next.machines = cleanMachines(patch.machines);
  if ("correctionsQueue" in patch) {
    if (patch.correctionsQueue !== null && typeof patch.correctionsQueue !== "string") throw bad("correctionsQueue must be a path or null.");
    next.correctionsQueue = optStr(patch.correctionsQueue) ?? null;
  }
  if ("hiddenFolders" in patch) {
    if (!Array.isArray(patch.hiddenFolders) || !patch.hiddenFolders.every(optStr)) throw bad("hiddenFolders must be a list of non-empty folder names.");
    next.hiddenFolders = patch.hiddenFolders.map(optStr);
  }
  if ("contentNames" in patch) {
    const n = patch.contentNames;
    if (!n || typeof n !== "object" || Array.isArray(n) || !Object.entries(n).every(([k, v]) => optStr(k) && optStr(v))) throw bad("contentNames must map project names to non-empty display names.");
    next.contentNames = Object.fromEntries(Object.entries(n).map(([k, v]) => [k.trim(), v.trim()]));
  }
  if ("connectorsDir" in patch) {
    if (patch.connectorsDir !== null && typeof patch.connectorsDir !== "string") throw bad("connectorsDir must be a path or null.");
    const v = optStr(patch.connectorsDir);
    if (v) next.connectorsDir = v; else delete next.connectorsDir;
  }
  // Settings merge per connector, so saving one connector's form keeps the others and any key the form does not show.
  if ("integrations" in patch) {
    const add = cleanIntegrations(patch.integrations), old = config.integrations ?? {};
    next.integrations = { ...old, ...Object.fromEntries(Object.entries(add).map(([id, cfg]) => [id, { ...old[id], ...cfg }])) };
  }
  if ("historySince" in patch) {
    const v = patch.historySince;
    if (v === null) delete next.historySince;
    else if (v === "now") next.historySince = new Date().toISOString();
    // A bare date means midnight on this computer, not midnight UTC.
    else if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(`${v}T00:00`))) next.historySince = new Date(`${v}T00:00`).toISOString();
    else if (typeof v === "string" && Number.isFinite(Date.parse(v))) next.historySince = new Date(v).toISOString();
    else throw bad("historySince must be \"now\", a date, or null.");
  }
  return next;
}

export function createSetup({ file }) {
  let config = defaultConfig();
  // A file that exists but does not load is kept as is; PUT refuses to write over it.
  let unreadable = null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, ""));
    config = applySetup({ ...config, ...parsed }, parsed);
  } catch (err) {
    if (err.code !== "ENOENT") unreadable = err.message;
  }

  const view = () => ({
    user: config.user, setupDone: config.setupDone, localMachine: config.machines.find((m) => m.local).name,
    machines: config.machines, correctionsQueue: config.correctionsQueue, historySince: config.historySince ?? null, contentNames: config.contentNames, configPath: file,
  });

  function put(patch) {
    if (unreadable) throw Object.assign(new Error(`${file} could not be read (${unreadable}). Fix or remove it, then restart Canopy.`), { status: 409 });
    const next = applySetup(config, patch);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeAtomic(file, JSON.stringify(next, null, 2) + "\n");
    config = next;
    return view();
  }

  function addMachine(name, label) {
    const n = optStr(name)?.toUpperCase();
    if (!n) throw bad("Every machine needs a name.");
    if (config.machines.some((m) => m.name === n)) return view();
    return put({ machines: [...config.machines, { name: n, label }] });
  }

  return { get: () => config, view, put, addMachine, file };
}

const sshText = (args) => new Promise((resolve) => {
  execFile("ssh", args, { timeout: 15_000, windowsHide: true }, (err, out) => resolve(err ? "" : String(out)));
});

/**
 * Saves the home folder of each ssh machine that has none, read from the remote $HOME, so its projects default to
 * <home>/Documents. Only a Mac or Linux shell prints an absolute POSIX path; a Windows one keeps the C:/Users/<user> guess.
 */
export async function fillRemoteHomes(setup, exec = sshText) {
  const missing = setup.get().machines.filter((m) => !m.local && m.ssh && !m.home);
  const found = {};
  await Promise.all(missing.map(async (m) => {
    const out = String(await exec(["-o", "ConnectTimeout=6", "-o", "BatchMode=yes", "--", m.ssh, "echo $HOME"])).trim();
    if (/^\/[^\r\n]*$/.test(out)) found[m.name] = out;
  }));
  if (!Object.keys(found).length) return false;
  setup.put({ machines: setup.get().machines.map((m) => (found[m.name] && !m.home ? { ...m, home: found[m.name] } : m)) });
  return true;
}

const HOOK_URL = /(https?:\/\/[^\s"']+?)\/hooks\//;

/** Finds the Canopy hook entries in a Claude settings.json. */
export function detectHooks(settingsPath = path.join(claudeHome(), "settings.json")) {
  let url = null;
  try {
    const hooks = JSON.parse(fs.readFileSync(settingsPath, "utf8").replace(/^﻿/, "")).hooks ?? {};
    for (const items of Object.values(hooks)) {
      for (const item of Array.isArray(items) ? items : []) {
        for (const h of item?.hooks ?? []) {
          const text = h?.type === "http" ? h.url : h?.type === "command" ? h.command : "";
          const m = HOOK_URL.exec(String(text ?? ""));
          if (m && (h.type === "http" || /X-Agent-Host/i.test(text))) url ??= m[1];
        }
      }
    }
  } catch {}
  return { installed: url !== null, url, settingsPath };
}

const STORAGE = [["icloud", "iCloud Drive"], ["gdrive", "Google Drive"], ["dropbox", "Dropbox"], ["onedrive", "OneDrive"], ["local", "Documents"]];

/** Cloud storage folders and Documents on this computer: [{ id, label, path, found }]. */
export function detectStorage({ plat = platform, env = process.env, exists = fs.existsSync, readdir = (d) => fs.readdirSync(d) } = {}) {
  const { home, path: p } = plat;
  const scan = (dir, prefix, sub = "") => {
    try { return readdir(dir).filter((n) => n.startsWith(prefix)).sort().map((n) => p.join(dir, n, sub)); } catch { return []; }
  };
  const cloud = p.join(home, "Library", "CloudStorage");
  const candidates = plat.win ? {
    icloud: [p.join(home, "iCloudDrive")],
    gdrive: ["G:/My Drive", p.join(home, "Google Drive"), p.join(home, "My Drive")],
    dropbox: [p.join(home, "Dropbox")],
    onedrive: [env.OneDrive, p.join(home, "OneDrive")].filter(Boolean),
  } : plat.mac ? {
    icloud: [p.join(home, "Library", "Mobile Documents", "com~apple~CloudDocs")],
    gdrive: [...scan(cloud, "GoogleDrive-", "My Drive"), p.join(home, "Google Drive")],
    dropbox: [p.join(cloud, "Dropbox"), p.join(home, "Dropbox")],
    onedrive: [...scan(cloud, "OneDrive-"), p.join(home, "OneDrive")],
  } : {
    icloud: [], gdrive: [p.join(home, "Google Drive")], dropbox: [p.join(home, "Dropbox")], onedrive: [p.join(home, "OneDrive")],
  };
  candidates.local = [p.join(home, "Documents")];
  return STORAGE.map(([id, label]) => {
    const list = candidates[id];
    const hit = list.find((c) => exists(c));
    return { id, label, path: hit ?? list[0] ?? "", found: !!hit };
  });
}

/** What this machine has installed, for the first-run screen. */
export function detect({ engines, local = localName(), claudeSettings, obsidian = platform.obsidianConfig() } = {}) {
  const found = engines?.get().hosts?.[local]?.engines ?? {};
  let vaults = [];
  try {
    vaults = Object.values(JSON.parse(fs.readFileSync(obsidian, "utf8")).vaults ?? {})
      .filter((v) => v?.path).map((v) => ({ name: path.basename(v.path), path: v.path }));
  } catch {}
  const storage = detectStorage();
  const pick = vaults[0] ? { id: "obsidian", path: vaults[0].path } : (storage.find((x) => x.found && x.id !== "local") ?? storage.find((x) => x.id === "local"));
  return {
    hostname: os.hostname(),
    user: os.userInfo().username,
    probing: !!engines?.busy?.(),
    engines: ENGINE_IDS.map((id) => ({ id, installed: !!found[id], version: found[id]?.version || null, path: found[id]?.path ?? null })),
    hooks: detectHooks(claudeSettings),
    vaults,
    storage,
    preselect: pick ? { id: pick.id, path: pick.path } : null,
  };
}

/** Runs tools/install_hooks.py --repair against this server. Exit 0 prints JSON {ok, changed}. */
export function hooksRepair({ port = 8790, py = platform.python, run = execFile, settings = path.join(claudeHome(), "settings.json"),
  script = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "tools", "install_hooks.py") } = {}) {
  if (!fs.existsSync(script)) return Promise.resolve({ ok: false, error: `The hook installer is missing from this install (${script}).` });
  return new Promise((resolve) => {
    run(py, ["-I", script, "--repair", "--url", `http://localhost:${port}`, "--settings", settings], { windowsHide: true, timeout: 30_000 }, (err, out, errOut) => {
      let body = null;
      try { body = JSON.parse(String(out)); } catch {}
      if (!err && body) return resolve(body);
      resolve({ ok: false, error: body?.error ?? (String(errOut || err?.message || "hook repair failed").trim().split(String.fromCharCode(10)).pop()) });
    });
  });
}

/** CLI: node server/setup.mjs --history-since now|off|<date> [--url http://127.0.0.1:8790]
 *  Asks the running server first so it applies the cutoff at once; with no server it writes canopy.json. */
export async function cli(argv, { dataDir = envVar("DATA") ?? platform.dataPath("events"), log = console.log } = {}) {
  const at = argv.indexOf("--history-since");
  if (at < 0 || !argv[at + 1]) { log("usage: node server/setup.mjs --history-since now|off|<date> [--url <server>]"); return 2; }
  const arg = argv[at + 1];
  const patch = { historySince: arg === "off" ? null : arg };
  const u = argv.indexOf("--url");
  const url = (u >= 0 ? argv[u + 1] : "http://127.0.0.1:8790").replace(/\/$/, "");
  try {
    const r = await fetch(`${url}/api/setup`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(patch), signal: AbortSignal.timeout(3000) });
    const body = await r.json();
    if (!r.ok) { log(body.error ?? `server answered ${r.status}`); return 1; }
    log(`historySince is ${body.historySince ?? "off"} (set on the running server).`);
    return 0;
  } catch {
    try {
      const view = createSetup({ file: configPathFor(dataDir) }).put(patch);
      log(`historySince is ${view.historySince ?? "off"} in ${view.configPath}. No server answered at ${url}; restart Canopy to apply it.`);
      return 0;
    } catch (err) { log(err.message); return 1; }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await cli(process.argv.slice(2));
