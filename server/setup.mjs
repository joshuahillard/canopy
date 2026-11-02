// Canopy's own config (canopy.json): who the user is and which machines send events.
import { claudeHome } from "./homes.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { writeAtomic } from "./vault.mjs";

export const ENGINE_IDS = ["claude", "codex", "cursor", "grok"];

export const configPathFor = (dataDir) => process.env.CANOPY_CONFIG ?? path.join(dataDir, "..", "canopy.json");

export const localName = () => (process.env.COMPUTERNAME || os.hostname()).toUpperCase();

export function defaultConfig() {
  return {
    version: 1,
    user: os.userInfo().username,
    setupDone: false,
    machines: [{ name: localName(), label: os.hostname(), local: true }],
    correctionsQueue: null,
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
    const ip = optStr(m.ip), ssh = optStr(m.ssh);
    if (ssh && !SSH_TARGET.test(ssh)) throw bad(`ssh for ${name} must be user@host or host, using letters, digits, dot, dash and underscore.`);
    return { name, label: optStr(m.label) ?? name, local: m.local === true, ...(ip ? { ip } : {}), ...(ssh ? { ssh } : {}) };
  });
  if (out.filter((m) => m.local).length !== 1) throw bad("Exactly one machine must be the local machine.");
  return out;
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
  return next;
}

export function createSetup({ file }) {
  let config = defaultConfig();
  // A file that exists but does not load is kept as is; PUT refuses to write over it.
  let unreadable = null;
  try {
    config = applySetup(config, JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, "")));
  } catch (err) {
    if (err.code !== "ENOENT") unreadable = err.message;
  }

  const view = () => ({
    user: config.user, setupDone: config.setupDone, localMachine: config.machines.find((m) => m.local).name,
    machines: config.machines, correctionsQueue: config.correctionsQueue, configPath: file,
  });

  function put(patch) {
    if (unreadable) throw Object.assign(new Error(`${file} could not be read (${unreadable}). Fix or remove it, then restart Canopy.`), { status: 409 });
    const next = applySetup(config, patch);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    writeAtomic(file, JSON.stringify(next, null, 2) + "\n");
    config = next;
    return view();
  }

  return { get: () => config, view, put, file };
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

function obsidianConfig() {
  if (process.env.OBSIDIAN_CONFIG) return process.env.OBSIDIAN_CONFIG;
  if (process.platform === "win32") return path.join(process.env.APPDATA ?? path.join(os.homedir(), "AppData", "Roaming"), "obsidian", "obsidian.json");
  if (process.platform === "darwin") return path.join(os.homedir(), "Library", "Application Support", "obsidian", "obsidian.json");
  return path.join(os.homedir(), ".config", "obsidian", "obsidian.json");
}

/** What this machine has installed, for the first-run screen. */
export function detect({ engines, local = localName(), claudeSettings, obsidian = obsidianConfig() } = {}) {
  const found = engines?.get().hosts?.[local]?.engines ?? {};
  let vaults = [];
  try {
    vaults = Object.values(JSON.parse(fs.readFileSync(obsidian, "utf8")).vaults ?? {})
      .filter((v) => v?.path).map((v) => ({ name: path.basename(v.path), path: v.path }));
  } catch {}
  return {
    hostname: os.hostname(),
    user: os.userInfo().username,
    probing: !!engines?.busy?.(),
    engines: ENGINE_IDS.map((id) => ({ id, installed: !!found[id], version: found[id]?.version || null, path: found[id]?.path ?? null })),
    hooks: detectHooks(claudeSettings),
    vaults,
  };
}
