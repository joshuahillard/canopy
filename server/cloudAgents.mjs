import { listCodexCloud } from "./codexCloud.mjs";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import { platform } from "./platform.mjs";

// Read-only listing commands only, run from the temp dir because codex writes error.log into its working folder. Windows npm shims (.cmd) go through platform.runCommand.
const defaultRun = (cmd, args) => new Promise((resolve, reject) => {
  const [file, argv, opts] = platform.runCommand(platform.cliDirs(cmd).find((f) => fs.existsSync(f)) ?? cmd, args);
  execFile(file, argv, { ...opts, cwd: os.tmpdir(), timeout: 20_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
    if (err) reject(new Error(String(stderr || err.message).trim().split("\n")[0] || "failed"));
    else resolve(String(stdout));
  });
});

// Cursor API key: the server's environment first; on Windows also the user registry, in case the server started before the key was set.
// The key is only ever sent in the Authorization header. It is never logged, returned or put in error text.
const defaultCursorKey = async () => {
  if (process.env.CURSOR_API_KEY) return process.env.CURSOR_API_KEY.trim();
  if (!platform.win) return null;
  return new Promise((resolve) => execFile("reg.exe", ["query", "HKCU\\Environment", "/v", "CURSOR_API_KEY"], { windowsHide: true, timeout: 5_000 }, (err, stdout) => {
    resolve(err ? null : /CURSOR_API_KEY\s+REG_(?:EXPAND_)?SZ\s+(\S+)/.exec(String(stdout))?.[1] ?? null);
  }));
};

const CURSOR_API = "https://api.cursor.com/v1/agents";
const CURSOR_DETAIL = 10;

/** Newest Cursor cloud agents, read-only. The list holds no repo or run state, so the newest few also read the agent and its latest run. */
async function listCursor(key, fetchFn) {
  const get = async (url) => {
    let res;
    try { res = await fetchFn(url, { headers: { Authorization: `Bearer ${key}`, Accept: "application/json" }, signal: AbortSignal.timeout(15_000) }); }
    catch { throw new Error("Cursor could not be reached."); }
    if (!res.ok) throw new Error(`Cursor API answered ${res.status}${res.status === 401 ? " (key not accepted)" : ""}`);
    return res.json();
  };
  const { items = [] } = await get(`${CURSOR_API}?limit=20`);
  return Promise.all(items.map(async (a, i) => {
    let agent = a, run = null;
    if (i < CURSOR_DETAIL) {
      [agent, run] = await Promise.all([
        get(`${CURSOR_API}/${encodeURIComponent(a.id)}`).catch(() => a),
        a.latestRunId ? get(`${CURSOR_API}/${encodeURIComponent(a.id)}/runs/${encodeURIComponent(a.latestRunId)}`).catch(() => null) : null,
      ]);
    }
    const repoUrl = agent.repos?.[0]?.url ?? null;
    return {
      ...blank, id: `cursor:${a.id}`, name: a.name || a.id, source: "cursor",
      status: run ? mapStatus(run.status) : a.status === "ACTIVE" ? "running" : "unknown",
      startedAt: ms(run?.createdAt ?? a.createdAt), durationMs: typeof run?.durationMs === "number" ? run.durationMs : null,
      repo: repoUrl ? repoUrl.replace(/^https?:\/\/(www\.)?github\.com\//, "").replace(/\.git$/, "") : null, url: a.url || null,
    };
  }));
}

const ms = (v) => { const t = typeof v === "number" ? v : Date.parse(v); return Number.isFinite(t) ? t : null; };

export function mapStatus(s, conclusion) {
  const v = String(conclusion || s || "").toLowerCase();
  if (["success", "completed", "ready", "applied", "done", "finished"].includes(v)) return "success";
  if (["failure", "failed", "error", "cancelled", "timed_out", "startup_failure", "expired"].includes(v)) return "failed";
  if (["in_progress", "running", "active", "busy", "creating", "waiting_for_background_work"].includes(v)) return "running";
  if (["queued", "pending", "waiting", "requested"].includes(v)) return "queued";
  return "unknown";
}

const blank = { id: null, name: null, source: null, status: "unknown", startedAt: null, durationMs: null, repo: null, url: null, tokens: null, cost: null };

function parseGithub(out, repo) {
  const rows = JSON.parse(out);
  return rows.map((r) => {
    const start = ms(r.createdAt);
    const end = ms(r.updatedAt);
    const done = r.status === "completed";
    return { ...blank, id: `gh:${repo}:${r.databaseId}`, name: r.displayTitle || r.name || "workflow run", source: "github", status: mapStatus(r.status, r.conclusion), startedAt: start, durationMs: done && start && end ? end - start : null, repo, url: r.url || null };
  });
}

// The cloud routine has no listing API Canopy can reach; each commit it pushes (author "Claude") marks one finished run.
function parseRoutineCommits(out, repo) {
  return JSON.parse(out).filter((c) => c.commit?.author?.name === "Claude").map((c) => ({
    ...blank, id: `routine:${repo}:${c.sha}`, name: c.commit.message.split("\n")[0], source: "claude", status: "success", startedAt: ms(c.commit.author.date), repo, url: c.html_url || null,
  }));
}

function parseCodex(j) {
  const tasks = Array.isArray(j) ? j : j.tasks || [];
  return tasks.map((t) => ({ ...blank, id: `codex:${t.id}`, name: t.title || t.name || String(t.id), source: "codex", status: mapStatus(t.status), startedAt: ms(t.created_at ?? t.createdAt ?? t.updated_at), repo: t.environment_label || t.repo || null, url: t.url || null }));
}

export function createCloudAgents({ run = defaultRun, codexList = listCodexCloud, cursorKey = defaultCursorKey, fetch: fetchFn = globalThis.fetch, now = Date.now, ttlMs = 60_000, repos = ["joshuahillard/agent-ops"] } = {}) {
  let cached = null;
  let cachedAt = 0;

  const probes = () => [
    { source: "github", label: "GitHub Actions", go: async () => (await Promise.all(repos.map(async (r) => parseGithub(await run("gh", ["run", "list", "--repo", r, "--limit", "20", "--json", "databaseId,name,displayTitle,status,conclusion,createdAt,updatedAt,url"]), r)))).flat() },
    { source: "codex", label: "Codex cloud tasks", go: async () => parseCodex(await codexList()) },
    { source: "claude", label: "Claude routines (from pushed commits)", go: async () => (await Promise.all(repos.map(async (r) => parseRoutineCommits(await run("gh", ["api", `repos/${r}/commits?per_page=30`]), r)))).flat() },
    { source: "cursor", label: "Cursor cloud agents", go: async () => {
      const key = await cursorKey();
      if (!key) throw new Error("CURSOR_API_KEY is not set");
      if (!/^[\w.-]{8,200}$/.test(key)) throw new Error("CURSOR_API_KEY is not in a valid format");
      return listCursor(key, fetchFn);
    } },
  ];

  let settled = [];
  const probe = async (p) => {
    try { return { p, runs: await p.go(), note: null }; }
    catch (e) {
      const note = String(e.message || e).slice(0, 200);
      const unsupported = p.source === "codex" && /^Sign in to Codex with ChatGPT/.test(note);
      return { p, runs: [], note, failed: true, unsupported };
    }
  };
  const assemble = () => ({
    generatedAt: now(),
    sources: settled.map(({ p, runs, note, failed, unsupported }) => ({ ...(unsupported ? { unsupported: true } : {}), source: p.source, label: p.label, reachable: !failed, note: failed ? note : `${runs.length} run${runs.length === 1 ? "" : "s"}` })),
    runs: settled.flatMap((s) => s.runs).sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0)),
  });
  async function build() {
    settled = await Promise.all(probes().map(probe));
    return assemble();
  }

  return {
    list() {
      if (!cached || now() - cachedAt >= ttlMs) {
        cachedAt = now();
        cached = build();
      }
      return cached;
    },
    /** Re-reads one source (a read-only listing) and swaps its result into the cached listing. */
    async retry(source) {
      await cached;
      const p = probes().find((x) => x.source === source);
      if (!p) return { ok: false, note: "unknown source" };
      const r = await probe(p);
      settled = settled.map((x) => (x.p.source === source ? r : x));
      cached = Promise.resolve(assemble());
      cachedAt = now();
      return { ok: !r.failed, note: r.note };
    },
  };
}
