// Agent CLI update checks and installs for this machine. The install commands are a fixed table, never request input.
import { execFile } from "node:child_process";
import path from "node:path";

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

const defaultRun = (file, args) => new Promise((resolve, reject) => {
  execFile(file, args, { windowsHide: true, timeout: 5 * 60_000, maxBuffer: 4 << 20 }, (err) => (err ? reject(err) : resolve()));
});

export function createHarnessUpdates({ installed, fetchImpl = fetch, run = defaultRun, refresh = async () => {}, claudePath = async () => "claude" } = {}) {
  let cache = null;

  const latestOf = async (pkg) => {
    const r = await fetchImpl(`https://registry.npmjs.org/${pkg}/latest`, { headers: { Accept: "application/json" } });
    if (!r.ok) throw new Error(`npm ${r.status}`);
    return parse((await r.json()).version);
  };

  async function list() {
    if (cache && Date.now() - cache.at < TTL) return cache.value;
    const have = await installed();
    const updates = [];
    await Promise.all(Object.entries(HARNESSES).map(async ([id, h]) => {
      try {
        const cur = parse(have?.[id]);
        if (!cur) return;
        const latest = await latestOf(h.pkg);
        if (latest && cmp(latest, cur) > 0) updates.push({ id, label: h.label, installed: cur, latest });
      } catch { /* a failed feed drops that harness */ }
    }));
    updates.sort((a, b) => a.id.localeCompare(b.id));
    const value = { updates };
    cache = { at: Date.now(), value };
    return value;
  }

  async function update(id) {
    const h = Object.hasOwn(HARNESSES, id) ? HARNESSES[id] : null;
    if (!h) throw Object.assign(new Error("unknown harness"), { status: 404 });
    try {
      const latest = await latestOf(h.pkg);
      if (id === "claude") await run(await claudePath(), ["update"]);
      else await run(process.execPath, [path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js"), "install", "-g", `${h.pkg}@latest`]);
      cache = null;
      await refresh();
      const v = parse((await installed())?.[id]);
      if (v && latest && cmp(v, latest) >= 0) return { ok: true, version: v };
      return { ok: false, error: `Still on ${v ?? "unknown"} after updating.` };
    } catch (err) {
      cache = null;
      return { ok: false, error: String(err?.code && typeof err.code === "string" ? `Update failed (${err.code}).` : "Update failed.") };
    }
  }

  return { list, update };
}
