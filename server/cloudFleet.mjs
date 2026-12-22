import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readJson } from "./jsonFile.mjs";
import { addDays } from "./workGraphData.mjs";

// The Cloud agents page: every cloud scheduled task that writes into the work vault's 20 Outputs/Cloud/<task>/
// folder, read from that folder and the vault's git history. Read only; nothing here writes to the vault.
const CLOUD = path.join("20 Outputs", "Cloud");
const TTL = 60_000;
const DAY = 86_400_000;
const HISTORY_DAYS = 14;

/** Crews and cadences for Josh's tasks. `cloud-crews.json` beside the data dir replaces this list when present. */
const DEFAULT_CREWS = [
  { id: "your-day", name: "Your day", color: "var(--cc-3)", agents: { "morning-agenda": "weekdays 7:30", "one-on-one-owed": "daily 13:35", "work-memory-sweep": "daily 13:40", "forge-pod-agenda": "tue,thu 8:00" } },
  { id: "solutions-board", name: "Solutions board", color: "var(--cc-1)", agents: { "board-hygiene-audit": "daily 13:30", "board-hygiene": "daily 13:30", "ced-reconcile": "daily 13:30", "dell-alignment": "weekdays 8:00" } },
  { id: "support", name: "Support and asks", color: "var(--cc-4)", agents: { "inbound-asks": "hourly 8-18 weekdays", "fde-digest": "weekdays 8:30", "linear-watch": "every 2h 8-18 weekdays" } },
  { id: "releases", name: "Releases", color: "var(--cc-7)", agents: { "eow-release-notes": "fri 13:30", "product-release-digest": "fri 13:30" } },
  { id: "harness", name: "Harness", color: "var(--cc-5)", agents: { "cloud-health-check": "hourly 6-21", "env-check": "once", "vault-tests": "daily 6:00" } },
];
const OTHER = { id: "other", name: "Unassigned", color: "var(--text-3)" };
const DAYS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const WEEKDAYS = new Set([1, 2, 3, 4, 5]);
const ALL_DAYS = new Set([0, 1, 2, 3, 4, 5, 6]);
const SEVERITY = { approval: "high", decision: "high", gap: "med", flagged: "med" };

/** "weekdays 7:30", "daily 13:35", "tue,thu 8:00", "fri 13:30", "hourly 8-18 weekdays", "every 2h 6-21", "once". */
export function parseCadence(text) {
  const words = String(text || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return { once: false, days: ALL_DAYS, at: null, hours: null, every: 1, perDay: 1 };
  if (words[0] === "once") return { once: true, days: ALL_DAYS, at: null, hours: null, every: 1, perDay: 0 };
  let days = ALL_DAYS, at = null, hours = null, every = 1;
  for (const w of words) {
    if (w === "weekdays") days = WEEKDAYS;
    else if (w === "daily" || w === "hourly") { if (w === "hourly") hours = [6, 21]; }
    else if (/^every$/.test(w)) continue;
    else if (/^\d+h$/.test(w)) { every = Number(w.slice(0, -1)) || 1; hours ??= [6, 21]; }
    else if (/^\d{1,2}-\d{1,2}$/.test(w)) hours = w.split("-").map(Number);
    else if (/^\d{1,2}:\d{2}$/.test(w)) at = w.split(":").map(Number);
    else if (w.split(",").every((d) => d in DAYS)) days = new Set(w.split(",").map((d) => DAYS[d]));
  }
  const perDay = hours ? Math.floor((hours[1] - hours[0]) / every) + 1 : 1;
  return { once: false, days, at: at ?? (hours ? null : [9, 0]), hours, every, perDay };
}

const fireTimes = (spec, day) => {
  if (!spec.days.has(day.getDay()) || (!spec.at && !spec.hours)) return [];
  const t = (h, m) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).getTime();
  if (!spec.hours) return [t(spec.at[0], spec.at[1])];
  const out = [];
  for (let h = spec.hours[0]; h <= spec.hours[1]; h += spec.every) out.push(t(h, 0));
  return out;
};

/** The next fire after `now` within eight days, or null. */
export function nextFire(spec, now) {
  if (spec.once) return null;
  for (let i = 0; i < 8; i++) {
    const day = new Date(addDays(now, i));
    const hit = fireTimes(spec, day).find((t) => t > now);
    if (hit) return hit;
  }
  return null;
}

/** The last fire at or before `now` within eight days, or null. */
export function prevFire(spec, now) {
  if (spec.once) return null;
  for (let i = 0; i < 8; i++) {
    const hit = fireTimes(spec, new Date(addDays(now, -i))).filter((t) => t <= now).at(-1);
    if (hit) return hit;
  }
  return null;
}

/** How many fires the cadence calls for in the seven days ending now. */
export function expectedRuns(spec, now) {
  if (spec.once) return 1;
  let n = 0;
  for (let i = 0; i < 7; i++) n += fireTimes(spec, new Date(addDays(now, -i))).filter((t) => t <= now).length;
  return n;
}

const localDay = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };

/** Commits touching 20 Outputs/Cloud in the last 14 days, from `git log --name-only` output split on \x1e records. */
export function parseLog(text) {
  const runs = [];
  for (const rec of text.split("\x1e")) {
    const lines = rec.trim().split("\n");
    const [head, ...files] = lines;
    if (!head) continue;
    const [at, subject = ""] = head.split("\t");
    if (/^auto-save/i.test(subject)) continue;
    const list = files.map((f) => f.trim()).filter(Boolean);
    const agent = list.map((f) => /^20 Outputs\/Cloud\/([^/]+)\//.exec(f)?.[1]).find(Boolean);
    if (!agent) continue;
    runs.push({ agent, at: Date.parse(at), subject, retry: /\b(rerun|second run|retry|fix)\b/i.test(subject), files: list });
  }
  return runs.sort((a, b) => b.at - a.at);
}

const defaultRun = (cwd, args) => new Promise((resolve, reject) => {
  execFile("git", args, { cwd, timeout: 20_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
    if (err) reject(new Error(String(stderr || err.message).trim().split("\n")[0] || "git failed"));
    else resolve(String(stdout));
  });
});

const latestReport = (dir) => fs.readdirSync(dir).filter((f) => f.endsWith(".md")).sort().at(-1) ?? null;

/** First body line of a report after its frontmatter, trimmed to one sentence's worth. */
export function reportSummary(text) {
  const body = text.startsWith("---") ? text.slice(text.indexOf("\n---", 3) + 4) : text;
  const line = (body.split("\n").map((l) => l.replace(/^[-*]\s+/, "").trim()).find((l) => l && !l.startsWith("#") && !l.startsWith("|") && !/^(HARNESS PROBLEM|NEEDS JOSH):/.test(l)) ?? "").replace(/^Summary:\s*/, "");
  return line.length > 160 ? `${line.slice(0, 157)}...` : line;
}

export function createCloudFleet({ vaultPath, crewsFile = null, run = defaultRun, now = Date.now } = {}) {
  let cache = null;

  const crews = () => {
    const custom = crewsFile && readJson(crewsFile, null)?.crews;
    return Array.isArray(custom) && custom.length ? custom : DEFAULT_CREWS;
  };

  async function build() {
    const t = now();
    const vault = vaultPath?.() ?? (fs.existsSync(path.join(os.homedir(), "Work", "Vault")) ? path.join(os.homedir(), "Work", "Vault") : null);
    const cloudDir = vault ? path.join(vault, CLOUD) : null;
    if (!cloudDir || !fs.existsSync(cloudDir)) return { generatedAt: t, vault, ok: false, note: "The work vault has no 20 Outputs/Cloud folder. Set the vault in Settings > Work vault.", crews: [], agents: [], needs: [], runs: [], problems: [], outputs: [] };

    let runs = [], tips = {}, note = null;
    try {
      runs = parseLog(await run(vault, ["log", "--no-merges", `--since=${HISTORY_DAYS}.days`, "--format=%x1e%aI%x09%s", "--name-only"]));
      for (const l of (await run(vault, ["for-each-ref", "--format=%(refname:short)\t%(committerdate:iso-strict)", "refs/remotes/origin/claude/", "refs/remotes/origin/codex/"])).split("\n")) {
        const [ref, at] = l.split("\t");
        if (ref) tips[ref.replace(/^origin\/(claude|codex)\//, "")] = Date.parse(at);
      }
    } catch (err) { note = err.message; }

    const crewList = crews();
    const crewOf = {};
    for (const c of crewList) for (const id of Object.keys(c.agents ?? {})) crewOf[id] = c;
    const folders = fs.readdirSync(cloudDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
    const ids = [...new Set([...folders, ...Object.keys(crewOf)])];
    const today = localDay(t);
    const problems = [], agents = [], localNeeds = [];
    const rootNeeds = (readJson(path.join(cloudDir, "needs-josh.json"), {}).items ?? []).filter((i) => i.id && i.title);

    for (const id of ids) {
      const dir = path.join(cloudDir, id);
      const crew = crewOf[id] ?? OTHER;
      const spec = parseCadence(crew.agents?.[id] ?? "");
      const state = readJson(path.join(dir, "state.json"), {});
      const mine = runs.filter((r) => r.agent === id);
      const file = fs.existsSync(dir) ? latestReport(dir) : null;
      const report = file ? `${CLOUD}/${id}/${file}`.replaceAll(path.sep, "/") : null;
      let summary = "";
      if (file) {
        const text = fs.readFileSync(path.join(dir, file), "utf8");
        summary = reportSummary(text);
        for (const l of text.split("\n")) if (/^HARNESS PROBLEM:/.test(l)) problems.push({ agent: id, at: mine[0]?.at ?? t, kind: "harness", line: l.replace(/^HARNESS PROBLEM:\s*/, "").trim() });
      }
      for (const r of state.reported ?? []) if (r.task && r.kind) problems.push({ agent: r.task, at: Date.parse(r.date) || t, kind: r.kind, line: `${r.kind} on ${r.date}, found by ${id}` });
      const lastAt = Date.parse(state.last_completed_at) || mine[0]?.at || null;
      const own = (readJson(path.join(dir, "needs-josh.json"), {}).items ?? []).filter((i) => i.id && i.title && !rootNeeds.some((r) => r.id === i.id));
      localNeeds.push(...own.map((i) => ({ ...i, task: id })));
      const needs = rootNeeds.filter((i) => i.task === id).length + own.length;
      const missed = prevFire(spec, t - DAY);
      const stale = !spec.once && lastAt != null && (spec.at || spec.hours ? missed != null && missed - 30 * 60_000 > lastAt : t - lastAt > 2 * DAY);
      const busy = tips[id] != null && lastAt != null && tips[id] > lastAt + 60_000;
      const status = needs ? "wait" : busy ? "busy" : !lastAt ? "soon" : stale ? "stale" : "ok";
      const days = Array.from({ length: 7 }, (_, i) => mine.filter((r) => localDay(r.at) === localDay(t - (6 - i) * DAY)).length);
      const name = id.split("-").map((w, i) => (i ? w : w[0].toUpperCase() + w.slice(1))).join(" ").replace(/\bfde\b/i, "FDE").replace(/\bced\b/i, "CED").replace(/\beow\b/i, "EOW").replace(/\bforge\b/i, "FORGE");
      agents.push({ id, name, crew: crew.id, cadence: crew.agents?.[id] ?? "", status, lastAt, nextAt: nextFire(spec, t), needs, summary, report, runs7: days.reduce((a, b) => a + b, 0), expected7: expectedRuns(spec, t), days, retries: mine.filter((r) => r.retry && t - r.at < 7 * DAY).length, failures: 0 });
    }
    problems.sort((a, b) => b.at - a.at);
    for (const a of agents) a.failures = problems.filter((p) => p.agent === a.id && t - p.at < 7 * DAY).length;

    const nameOf = Object.fromEntries(agents.map((a) => [a.id, a.name]));
    const needs = [...rootNeeds, ...localNeeds].map((i) => ({
      id: i.id, title: i.title, kind: i.kind ?? "", crew: (crewOf[i.task] ?? OTHER).id, agent: nameOf[i.task] ?? i.task ?? "", context: i.context ?? "", due: i.due ?? null, report: i.report ?? null, severity: SEVERITY[i.kind] ?? "low",
    }));
    const outputs = [];
    for (const r of runs) if (localDay(r.at) === today) for (const f of r.files) if (!f.startsWith("20 Outputs/Cloud/") && !outputs.some((o) => o.path === f)) outputs.push({ path: f, agent: r.agent, at: r.at });
    const outCrews = [...crewList.map((c) => ({ id: c.id, name: c.name, color: c.color, agents: agents.filter((a) => a.crew === c.id).map((a) => a.id) })), { ...OTHER, agents: agents.filter((a) => a.crew === OTHER.id).map((a) => a.id) }].filter((c) => c.agents.length);
    return { generatedAt: t, vault, ok: true, ...(note ? { note } : {}), crews: outCrews, agents, needs, runs, problems, outputs };
  }

  return {
    /** Drops the cached read so the next list() reads the vault again. */
    refresh() { cache = null; },
    list() {
      if (cache && now() - cache.at < TTL) return cache.value;
      const value = build().catch((err) => ({ generatedAt: now(), vault: null, ok: false, note: err.message, crews: [], agents: [], needs: [], runs: [], problems: [], outputs: [] }));
      cache = { at: now(), value };
      return value;
    },
  };
}
