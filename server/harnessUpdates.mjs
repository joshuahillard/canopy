// Agent CLI update checks and installs for this machine. The install commands are a fixed table, never request input.
import { execFile } from "node:child_process";
import { platform as defaultPlatform } from "./platform.mjs";

const TTL = 30 * 60_000;
const SEMVER = /\d+\.\d+\.\d+/;
const HARNESSES = {
  claude: { label: "Claude Code", pkg: "@anthropic-ai/claude-code" },
  codex: { label: "Codex", pkg: "@openai/codex" },
};

const parse = (s) => String(s ?? "").match(SEMVER)?.[0];
const cmp = (a, b) => {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return 0;
};

const defaultRun = (file, args, opts = {}) => new Promise((resolve, reject) => {
  execFile(file, args, { ...opts, windowsHide: true, timeout: 5 * 60_000, maxBuffer: 4 << 20 }, (err) => (err ? reject(err) : resolve()));
});

export function createHarnessUpdates({ installed, fetchImpl = fetch, run = defaultRun, refresh = async () => {}, pathOf = async (id) => (id === "claude" ? "claude" : null), claudeInstalls = async () => [], platform = defaultPlatform, fetchTimeoutMs = 15_000, execPath = process.execPath } = {}) {
  let cache = null;

  const latestOf = async (pkg) => {
    const r = await fetchImpl(`https://registry.npmjs.org/${pkg}/latest`, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(fetchTimeoutMs) });
    if (!r.ok) throw new Error(`npm ${r.status}`);
    return parse((await r.json()).version);
  };

  async function list() {
    const have = await installed();
    const versions = JSON.stringify(Object.keys(HARNESSES).map((id) => parse(have?.[id])));
    if (cache && cache.versions === versions && Date.now() - cache.at < TTL) return cache.value;
    const updates = [];
    let failed = false;
    await Promise.all(Object.entries(HARNESSES).map(async ([id, h]) => {
      try {
        const cur = parse(have?.[id]);
        if (!cur) return;
        const latest = await latestOf(h.pkg);
        if (latest && cmp(latest, cur) > 0) updates.push({ id, label: h.label, installed: cur, latest });
      } catch { failed = true; /* a failed feed drops that harness */ }
    }));
    updates.sort((a, b) => a.id.localeCompare(b.id));
    const value = { updates };
    // A failed feed is retried after a minute instead of on every call.
    cache = { at: failed ? Date.now() - TTL + 60_000 : Date.now(), versions, value };
    return value;
  }

  async function update(id) {
    const h = Object.hasOwn(HARNESSES, id) ? HARNESSES[id] : null;
    if (!h) throw Object.assign(new Error("unknown harness"), { status: 404 });
    try {
      const latest = await latestOf(h.pkg);
      // Each CLI updates itself the way it was installed (npm, Homebrew or Codex's standalone installer).
      const here = await pathOf(id);
      const npm = platform.runCommand(execPath, [platform.npmCliPath(execPath), "install", "-g", `${h.pkg}@latest`]);
      if (!here) await run(...npm);
      else {
        try { await run(...platform.runCommand(here, ["update"])); }
        // A Codex older than its `update` command falls back to npm.
        catch (e) { if (id !== "codex") throw e; await run(...npm); }
      }
      cache = null;
      await refresh();
      const v = parse((await installed())?.[id]);
      if (v && latest && cmp(v, latest) >= 0) return { ok: true, version: v };
      // `claude update` updates the install recorded in ~/.claude.json, which can differ from the one Canopy runs.
      const other = id === "claude" && latest && (await claudeInstalls()).find((c) => c.path !== here && cmp(parse(c.version) ?? "0.0.0", latest) >= 0);
      if (other) return { ok: false, error: `Updated a different install: ${other.path} is on ${parse(other.version)}. Canopy runs ${here}, still on ${v ?? "unknown"}. Remove the old copy at ${here} and restart Canopy.` };
      return { ok: false, error: `Still on ${v ?? "unknown"} after updating.` };
    } catch (err) {
      cache = null;
      return { ok: false, error: String(err?.code && typeof err.code === "string" ? `Update failed (${err.code}).` : "Update failed.") };
    }
  }

  return { list, update };
}
