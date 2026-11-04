// Named accounts per CLI. Each extra Claude or Codex account gets its own config folder that links every
// shared item (skills, hooks, settings, history) to the default folder, so only the sign-in differs.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { platform } from "./platform.mjs";
import { writeAtomic } from "./vault.mjs";
import { claudeJsonPath } from "./homes.mjs";

// Per CLI: the env var that moves its config folder, the default folder, and what stays per account.
export const HOMES = {
  claude: { env: "CLAUDE_CONFIG_DIR", base: () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), own: [".credentials.json", ".claude.json"] },
  codex: { env: "CODEX_HOME", base: () => process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), own: ["auth.json"] },
};

// A default account's id is its connector id.
const isDefault = (id) => /^[a-z]+$/.test(id);

const bad = (status, message) => Object.assign(new Error(message), { status });
const cleanName = (v) => {
  if (typeof v !== "string" || !v.trim()) throw bad(400, "Account name is required.");
  return v.trim().slice(0, 60);
};

// Link every entry of the default folder that is not per account. Runs before each use, so new skills show up.
function linkShared(provider, home) {
  const { base, own } = HOMES[provider];
  fs.mkdirSync(home, { recursive: true });
  let entries = [];
  try { entries = fs.readdirSync(base(), { withFileTypes: true }); } catch {}
  for (const e of entries) {
    if (own.includes(e.name)) continue;
    const dest = path.join(home, e.name);
    const src = path.join(base(), e.name);
    // Windows without Developer Mode refuses file symlinks, so a hard link or copy stands in and is redone when the shared file is newer.
    const d = fs.lstatSync(dest, { throwIfNoEntry: false });
    if (d && (d.isSymbolicLink() || d.isDirectory() || d.mtimeMs >= (fs.statSync(src, { throwIfNoEntry: false })?.mtimeMs ?? 0))) continue;
    if (d) fs.unlinkSync(dest);
    try { fs.symlinkSync(src, dest, e.isDirectory() ? "junction" : "file"); }
    catch { if (!e.isDirectory()) { try { fs.linkSync(src, dest); } catch { fs.copyFileSync(src, dest); } } }
  }
  // Claude keeps global state (MCP servers, trusted folders) in .claude.json; start from a copy without the sign-in.
  if (provider === "claude" && !fs.existsSync(path.join(home, ".claude.json"))) {
    try {
      const j = JSON.parse(fs.readFileSync(claudeJsonPath(), "utf8"));
      delete j.oauthAccount;
      delete j.primaryApiKey;
      fs.writeFileSync(path.join(home, ".claude.json"), JSON.stringify(j, null, 2), { mode: 0o600 });
    } catch {}
  }
}

export function createAccounts({ file = process.env.CANOPY_ACCOUNTS ?? platform.dataPath("accounts.json") } = {}) {
  let data = { names: {}, extra: [] };
  try { data = { ...data, ...JSON.parse(fs.readFileSync(file, "utf8")) }; } catch {}
  const homeOf = (id) => {
    if (!/^(claude|codex)-[0-9a-f]{6}$/.test(id)) throw bad(400, "bad account id");
    return path.join(path.dirname(file), "accounts", id);
  };
  const save = () => { fs.mkdirSync(path.dirname(file), { recursive: true }); writeAtomic(file, JSON.stringify(data, null, 2)); };

  // The default account's id is the connector id. Extra accounts are "<connector>-<hex>".
  const list = (connector) => [
    { id: connector, name: data.names[connector] ?? "Default", default: true },
    ...data.extra.filter((a) => a.connector === connector).map((a) => ({ id: a.id, name: a.name, default: false })),
  ];
  const find = (id) => data.extra.find((a) => a.id === id);

  return {
    list,
    multi: (connector) => Object.hasOwn(HOMES, connector),
    // The connector an account belongs to, or null when the id is unknown.
    connectorOf: (id) => (isDefault(id) ? id : find(id)?.connector ?? null),
    add(connector, name) {
      if (!Object.hasOwn(HOMES, connector)) throw bad(400, `${connector} keeps one sign-in at a time.`);
      const a = { id: `${connector}-${randomBytes(3).toString("hex")}`, connector, name: cleanName(name) };
      data.extra.push(a);
      save();
      linkShared(connector, homeOf(a.id));
      return { id: a.id, name: a.name, default: false };
    },
    rename(id, name) {
      const a = find(id);
      if (a) a.name = cleanName(name); else data.names[id] = cleanName(name);
      save();
    },
    remove(id) {
      if (!find(id)) throw bad(400, "The default account cannot be removed.");
      const external = find(id).home;
      data.extra = data.extra.filter((a) => a.id !== id);
      save();
      if (external) return;
      // Unlink the shared links first so removal can never follow one into the default folder.
      const home = homeOf(id);
      let entries = [];
      try { entries = fs.readdirSync(home); } catch {}
      for (const name of entries) {
        const f = path.join(home, name);
        if (fs.lstatSync(f).isSymbolicLink()) fs.unlinkSync(f);
      }
      fs.rmSync(home, { recursive: true, force: true });
    },
    // Env for a CLI run on this account. Empty for a default account.
    env(id) {
      if (!id || isDefault(id)) return {};
      const a = find(id);
      if (!a) throw bad(409, "This chat's account was removed. Hand it off to another account.");
      // An account with its own home is a login folder another app owns; use it as it is and never relink or delete it.
      if (a.home) return { [HOMES[a.connector].env]: a.home };
      linkShared(a.connector, homeOf(a.id));
      return { [HOMES[a.connector].env]: homeOf(a.id) };
    },
  };
}

let shared;
export const accounts = () => (shared ??= createAccounts());
