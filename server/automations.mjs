import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { platform } from "./platform.mjs";
import { writeAtomic } from "./vault.mjs";
import { SESSION_MODES } from "./claudeAdapter.mjs";

export const SENTINEL = "NOTHING_TO_REPORT";
const MAX_AUTOMATIONS = 20;
const MAX_RUNS = 200;
const MAX_SEEN = 500;
const MAX_GONE = 1000;
const DEFAULT_GRACE_MIN = 120;
const MAX_TRIGGERS = 8;
const TIMEOUT_MS = 3600_000;
const APPROVAL_MS = 12 * 3600_000;
const POLL_MS = 5 * 60_000;
const CLOUD_POLL_MS = 30_000;
const TICK_CAP_MS = 60_000;
const ACTIVE = new Set(["pending", "running", "waiting"]);

const fail = (status, message) => Object.assign(new Error(message), { status });
export const EVENTS = { github: ["pull_request_opened", "draft_opened", "issue_opened"], linear: ["issue_created"] };
const NO_CONNECTOR = ["jira", "gitlab", "azuredevops"];
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** First due time strictly after `afterMs`, in local time. A time that does not exist (spring forward) moves forward; a repeated hour (fall back) fires once. */
export function nextDue(schedule, afterMs) {
  if (schedule.kind === "hourly") {
    const d = new Date(afterMs);
    d.setMinutes(schedule.minute, 0, 0);
    let t = d.getTime();
    while (t <= afterMs) t += 3600_000;
    return t;
  }
  const [h, m] = schedule.time.split(":").map(Number);
  const base = new Date(afterMs);
  for (let i = 0; i < 9; i++) {
    const day = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
    const dow = day.getDay();
    if (schedule.kind === "weekdays" && (dow === 0 || dow === 6)) continue;
    if (schedule.kind === "weekly" && dow !== schedule.dayOfWeek) continue;
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m, 0, 0).getTime();
    if (at > afterMs) return at;
  }
  return null;
}

function checkSchedule(s) {
  if (!s || typeof s !== "object") throw fail(400, "schedule is required");
  if (s.kind === "hourly") {
    if (!Number.isInteger(s.minute) || s.minute < 0 || s.minute > 59) throw fail(400, "minute must be 0 to 59");
    return { kind: "hourly", minute: s.minute };
  }
  if (!["daily", "weekdays", "weekly"].includes(s.kind)) throw fail(400, "unknown schedule kind");
  if (typeof s.time !== "string" || !HHMM.test(s.time)) throw fail(400, "time must be HH:MM");
  if (s.kind !== "weekly") return { kind: s.kind, time: s.time };
  if (!Number.isInteger(s.dayOfWeek) || s.dayOfWeek < 0 || s.dayOfWeek > 6) throw fail(400, "dayOfWeek must be 0 (Sunday) to 6");
  return { kind: "weekly", dayOfWeek: s.dayOfWeek, time: s.time };
}

const str = (v, name, max, required = true) => {
  if (v == null || v === "") { if (required) throw fail(400, `${name} is required`); return null; }
  if (typeof v !== "string" || v.length > max) throw fail(400, `${name} must be text up to ${max} characters`);
  const t = v.trim();
  if (!t && required) throw fail(400, `${name} is required`);
  return t || null;
};

/** One trigger in its stored shape. Time triggers carry a schedule; github and linear triggers carry an event and optional filters. */
function cleanTrigger(t, id) {
  if (!t || typeof t !== "object") throw fail(400, "unknown trigger");
  if (NO_CONNECTOR.includes(t.kind)) throw fail(400, `${t.kind}: no connector in Canopy`);
  if (!["time", "github", "linear"].includes(t.kind)) throw fail(400, "unknown trigger");
  const out = { id: typeof t.id === "string" && t.id ? t.id : id, kind: t.kind, event: "schedule", scheduleKind: "daily", minute: 0, time: "09:00", dayOfWeek: 1, repo: "", branch: "", actor: "" };
  if (t.kind === "time") {
    const s = checkSchedule({ kind: t.scheduleKind, minute: t.minute, time: t.time, dayOfWeek: t.dayOfWeek });
    return { ...out, scheduleKind: s.kind, minute: s.minute ?? 0, time: s.time ?? "09:00", dayOfWeek: s.dayOfWeek ?? 1 };
  }
  const event = t.event === "pr" ? "pull_request_opened" : t.event ?? (t.kind === "linear" ? "issue_created" : undefined);
  if (!EVENTS[t.kind].includes(event)) throw fail(400, `unsupported ${t.kind} event`);
  return { ...out, event, repo: str(t.repo, "repo", 200, false) ?? "", branch: str(t.branch, "branch", 200, false) ?? "", actor: str(t.actor, "actor", 100, false) ?? "" };
}

/** Old single-trigger shape: `trigger` plus `schedule`. `id(isTime)` names the trigger it becomes. */
function legacyTriggers(b, id) {
  const t = b.trigger ?? { kind: "time" };
  if (t.kind !== "time") return [{ kind: t.kind, event: t.event, id: id(false) }];
  const s = checkSchedule(b.schedule);
  return [{ ...s, kind: "time", scheduleKind: s.kind, id: id(true) }];
}

function clean(b, prev, uid) {
  const list = b.triggers ?? legacyTriggers(b, (time) => prev.find((p) => (p.kind === "time") === time)?.id);
  if (!Array.isArray(list) || list.length < 1 || list.length > MAX_TRIGGERS) throw fail(400, `1 to ${MAX_TRIGGERS} triggers are required`);
  const triggers = list.map((t) => cleanTrigger(t, uid()));
  if (new Set(triggers.map((t) => t.id)).size !== triggers.length) throw fail(400, "trigger ids must be unique");
  const time = triggers.find((t) => t.kind === "time");
  const event = triggers.find((t) => t.kind !== "time");
  const mode = b.workspace?.mode ?? "current";
  const permission = b.mode ?? "acceptEdits";
  if (!SESSION_MODES.includes(permission)) throw fail(400, "unknown permission mode");
  if (!["current", "worktree", "existing"].includes(mode)) throw fail(400, "unknown workspace mode");
  const grace = b.missedRunGraceMinutes ?? DEFAULT_GRACE_MIN;
  if (!Number.isInteger(grace) || grace < 0 || grace > 10_080) throw fail(400, "missedRunGraceMinutes must be 0 to 10080");
  const cwd = str(b.cwd, "cwd", 1000);
  return {
    name: str(b.name, "name", 100),
    description: str(b.description, "description", 2000, false),
    prompt: str(b.prompt, "prompt", 20_000),
    cwd,
    model: str(b.model, "model", 100, false),
    agent: str(b.agent, "agent", 100, false),
    canopy: str(b.canopy, "canopy", 100, false),
    mode: permission,
    triggers,
    missedRunGraceMinutes: grace,
    trigger: event ? (event.kind === "github" ? { kind: "github", event: "pr" } : { kind: "linear" }) : { kind: "time" },
    schedule: time ? checkSchedule({ ...time, kind: time.scheduleKind }) : null,
    workspace: mode === "existing" ? { mode, path: str(b.workspace.path, "workspace path", 1000) } : { mode },
    enabled: b.enabled !== false,
  };
}

// Fields each event carries. A filter on a field the event never has (an issue's branch) is ignored;
// a filter on a field it does carry fails when the item lacks it. An item's actor may list several names.
const FILTERS = { pull_request_opened: ["repo", "branch", "actor"], issue_opened: ["repo", "actor"], draft_opened: ["repo", "actor"], issue_created: ["actor"] };
const matches = (t, item) => (FILTERS[t.event] ?? []).every((k) => !t[k] || [item[k] ?? []].flat().some((v) => v.toLowerCase() === t[k].toLowerCase()));
const repoOfUrl = (url) => /^https:\/\/github\.com\/([^/]+\/[^/]+)\//.exec(url ?? "")?.[1];
const runView = (r) => (r.status === "done" && !r.posted ? { ...r, skipped: true } : r);

const defaultGit = (args, cwd) => new Promise((resolve) => {
  execFile("git", args, { cwd, windowsHide: true, timeout: 60_000 }, (err, stdout, stderr) => {
    resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout: String(stdout ?? ""), stderr: String(stderr || err?.message || "") });
  });
});

export function createAutomations({
  file, sessions, connectors, remote = null, now = Date.now, uid = randomUUID, git = defaultGit,
  setTimer = (fn, ms) => setTimeout(fn, ms).unref?.() ?? 0, clearTimer = clearTimeout, cfg = {},
}) {
  const worktrees = cfg.worktreesDir ?? platform.dataPath("automation-worktrees");
  const device = cfg.device ?? "local";
  let db = { automations: [], runs: [] };
  try {
    const d = JSON.parse(fs.readFileSync(file, "utf8"));
    if (Array.isArray(d.automations) && Array.isArray(d.runs)) db = d;
  } catch { /* missing or corrupt: start empty */ }

  // Records from before multi-trigger carry only `trigger` and `schedule`; build `triggers` from them.
  for (const a of db.automations) {
    a.missedRunGraceMinutes ??= DEFAULT_GRACE_MIN;
    if (Array.isArray(a.triggers)) { a.seeded ??= []; continue; }
    try { a.triggers = legacyTriggers(a, (time) => `${a.id}-${time ? "time" : "event"}`).map((t) => cleanTrigger(t)); } catch { a.triggers = []; }
    const ev = a.triggers.find((t) => t.kind !== "time");
    a.seen = ev ? (a.seen ?? []).map((k) => `${ev.id}|${k}`) : [];
    a.seeded = ev && a.polled ? [ev.id] : [];
    delete a.polled;
  }
  for (const r of db.runs) { r.trigger ??= r.source ? "event" : "scheduled"; r.event ??= null; }
  if (!Array.isArray(db.gone)) db.gone = [];

  const live = new Map();
  const starts = new Set();
  const cleanups = new Set();
  let stopping = false;
  let tickTimer = null;
  let pollTimer = null;
  let started = false;

  const save = () => {
    try {
      fs.mkdirSync(platform.path.dirname(file), { recursive: true });
      writeAtomic(file, JSON.stringify(db));
    } catch (err) { console.error(`canopy: could not save automations: ${err.message}`); }
  };
  const find = (id) => db.automations.find((a) => a.id === id) ?? (() => { throw fail(404, "no such automation"); })();
  const findRun = (id) => db.runs.find((r) => r.id === id) ?? (() => { throw fail(404, "no such run"); })();
  const active = (a) => db.runs.some((r) => r.automationId === a.id && ACTIVE.has(r.status));
  const runsOf = (a) => db.runs.filter((r) => r.automationId === a.id);

  /** Earliest due time after `after` across the automation's time triggers. */
  const dueAfter = (a, after) => {
    const dues = a.triggers.filter((t) => t.kind === "time").map((t) => nextDue({ ...t, kind: t.scheduleKind }, after)).filter((d) => d !== null);
    return dues.length ? Math.min(...dues) : null;
  };
  const nextOf = (a) => (a.enabled ? dueAfter(a, a.lastDue) : null);
  const view = (a) => {
    const due = nextOf(a);
    const { lastDue, seen, seeded, polledAt, ...rest } = a;
    const last = runsOf(a).at(-1);
    return { ...rest, nextDue: due === null ? null : new Date(due).toISOString(), lastRun: last ? runView(last) : null };
  };

  const quietChat = (r) => r.sessionId && !r.posted && !r.needsInput;
  // A quiet run's chat goes with its run. Claude's transcript and hook state for it remain, so its Claude id stays hidden.
  const forget = (r) => {
    if (!quietChat(r)) return;
    const claude = sessions.list().find((s) => s.id === r.sessionId)?.claudeSessionId;
    if (claude) db.gone = [...db.gone, claude].slice(-MAX_GONE);
    try { sessions.remove(r.sessionId); } catch { /* chat already deleted */ }
  };

  function trim() {
    while (db.runs.length > MAX_RUNS) {
      const i = db.runs.findIndex((r) => !ACTIVE.has(r.status));
      if (i < 0) break;
      forget(db.runs.splice(i, 1)[0]);
    }
  }

  function record(a, fields) {
    const run = {
      id: uid(), automationId: a.id, status: "pending", reason: null, due: null, source: null, trigger: "manual", event: null,
      startedAt: new Date(now()).toISOString(), endedAt: null, sessionId: null, claudeSessionId: null,
      cwd: null, repo: null, base: null, branch: null, posted: false, needsInput: false, summary: null, error: null, ...fields,
    };
    db.runs.push(run);
    trim();
    return run;
  }

  function end(run, status, error = null) {
    const l = live.get(run.id);
    const text = (l?.text ?? "").trim();
    const quiet = text === SENTINEL || !!l?.quiet;
    if (l) {
      clearTimer(l.timeout); clearTimer(l.approval); clearTimer(l.poll); l.unsub?.();
      live.delete(run.id);
      if (run.cloudId) { if (status !== "done" || quiet) remote.stop(run.cloudId).catch(() => {}); }
      else try { sessions.stop(run.sessionId); } catch { /* already gone */ }
    }
    run.status = status;
    run.error = error;
    run.endedAt = new Date(now()).toISOString();
    run.posted = !!text && !quiet;
    run.summary = text ? text.slice(0, 500) : null;
    save();
    if (run.branch) cleanup(run);
  }

  // A worktree with uncommitted or untracked files stays on disk with its branch, so the run's edits survive.
  function cleanup(run) {
    const p = (async () => {
      if ((await git(["worktree", "remove", run.cwd], run.repo)).code !== 0) { run.kept = true; save(); return; }
      if (!run.base) return;
      const r = await git(["rev-list", "--count", `${run.base}..${run.branch}`], run.repo);
      if (r.code === 0 && r.stdout.trim() === "0") await git(["branch", "-D", run.branch], run.repo);
    })().catch(() => {}).finally(() => cleanups.delete(p));
    cleanups.add(p);
  }

  const armTimeout = (run, l) => {
    l.armedAt = now();
    l.timeout = setTimer(() => end(run, "failed", "timed out"), l.budget);
  };

  function watch(run) {
    const l = live.get(run.id);
    l.unsub = sessions.subscribe(run.sessionId, (ev) => {
      if (live.get(run.id) !== l) return;
      if (ev.type === "assistant_text") {
        l.text = l.text ? `${l.text}\n\n${ev.text}` : ev.text;
        if (ev.text.trim() === SENTINEL) l.quiet = true;
      }
      else if (ev.type === "error") l.lastError = ev.message ?? ev.error ?? "error";
      else if (ev.type === "end" && ev.code) end(run, "failed", l.lastError ?? `exited with code ${ev.code}`);
      else if (ev.type === "status") {
        if (ev.status === "waiting") {
          if (run.status === "waiting") return;
          run.status = "waiting"; run.needsInput = true;
          clearTimer(l.timeout);
          l.budget -= now() - l.armedAt;
          l.approval = setTimer(() => end(run, "cancelled", "approval timed out"), APPROVAL_MS);
          save();
        } else if (ev.status === "running") {
          if (run.status === "waiting") { clearTimer(l.approval); armTimeout(run, l); }
          run.status = "running";
          save();
        } else if (ev.status === "idle") end(run, "done");
        else if (ev.status === "error") end(run, "failed", l.lastError ?? "session error");
        else if (ev.status === "stopped") end(run, "cancelled", "stopped");
      }
    });
  }

  // A cloud agent run is a background Remote Control session; its turn is over when the session goes idle.
  function watchCloud(run) {
    const l = live.get(run.id);
    const check = async () => {
      if (live.get(run.id) !== l) return;
      try {
        const p = await remote.poll(run.cloudId);
        if (live.get(run.id) !== l) return;
        run.url = p.url ?? run.url;
        if (p.state === "done") { l.text = p.text ?? ""; return end(run, "done"); }
        if (p.state === "ended") return end(run, "failed", "the cloud session ended before it answered");
      } catch { /* a failed poll retries; the run timeout still ends it */ }
      l.poll = setTimer(check, CLOUD_POLL_MS);
    };
    l.poll = setTimer(check, CLOUD_POLL_MS);
  }

  async function startCloud(run, a, prompt) {
    if (!remote) throw new Error("cloud agents are not set up");
    // One live session per habit: the previous run's session stops; its conversation stays on claude.ai and resumes.
    const prev = runsOf(a).filter((r) => r.cloudId && r !== run).at(-1);
    if (prev) remote.stop(prev.cloudId).catch(() => {});
    const r = await remote.start(a.agent, { prompt, cwd: a.cwd, automationId: a.id });
    if (run.status !== "pending") { remote.stop(r.id).catch(() => {}); return; }
    Object.assign(run, { cwd: a.cwd, cloudId: r.id, account: r.account, status: "running" });
    live.set(run.id, { text: "", budget: TIMEOUT_MS });
    armTimeout(run, live.get(run.id));
    watchCloud(run);
    save();
  }

  async function start(run, a, source) {
    const prompt = `${a.prompt}${source ? `\n\nTriggered by: ${source.title}\n${source.url ?? ""}` : ""}\n\nIf there is nothing worth reporting, reply with exactly ${SENTINEL}.`;
    try {
      if (a.agent) {
        await startCloud(run, a, prompt);
        return run;
      }
      let cwd = a.cwd;
      if (a.workspace.mode === "existing") cwd = a.workspace.path;
      else if (a.workspace.mode === "worktree") {
        const dir = platform.path.join(worktrees, run.id);
        const branch = `canopy-auto/${run.id.slice(0, 8)}`;
        await git(["worktree", "prune"], a.cwd);
        const head = await git(["rev-parse", "HEAD"], a.cwd);
        const r = await git(["worktree", "add", dir, "-b", branch], a.cwd);
        if (r.code !== 0) throw new Error(`worktree failed: ${r.stderr.trim() || r.code}`);
        cwd = dir;
        Object.assign(run, { repo: a.cwd, base: head.code === 0 ? head.stdout.trim() : "", branch, cwd: dir });
      }
      if (stopping && run.status === "pending") end(run, "cancelled", "server stopping");
      else if (run.status !== "pending" && run.branch) cleanup(run);
      if (run.status !== "pending") return run;
      run.cwd = cwd;
      const view = sessions.create({ cwd, model: a.model || undefined, prompt, title: a.name, mode: a.mode ?? "acceptEdits", device: a.device ?? device });
      run.sessionId = view.id;
      run.status = "running";
      live.set(run.id, { text: "", budget: TIMEOUT_MS });
      armTimeout(run, live.get(run.id));
      watch(run);
      save();
      if (view.status === "error") end(run, "failed", live.get(run.id)?.lastError ?? "the chat failed to start");
    } catch (err) {
      end(run, "failed", err.message);
    }
    return run;
  }

  function fire(a, { due = null, source = null, event = null } = {}) {
    if (stopping || active(a)) return null;
    const trigger = source ? "event" : due !== null ? "scheduled" : "manual";
    const run = record(a, { due: due === null ? null : new Date(due).toISOString(), source, trigger, event });
    const p = start(run, a, source).finally(() => starts.delete(p));
    starts.add(p);
    return p;
  }

  async function tick() {
    const t = now();
    for (const a of db.automations) {
      if (!a.enabled) continue;
      let latest = null;
      for (let due = dueAfter(a, a.lastDue); due !== null && due <= t; due = dueAfter(a, due)) latest = due;
      if (latest === null) continue;
      a.lastDue = latest;
      const skip = (why) => end(record(a, { due: new Date(latest).toISOString(), trigger: "scheduled" }), "cancelled", why);
      // A tick can land a few seconds after the due time, so "do not catch up" (grace 0) still allows one tick of delay.
      if (t - latest > Math.max(a.missedRunGraceMinutes * 60_000, TICK_CAP_MS)) skip("missed");
      else if (active(a)) skip("previous run still going");
      else fire(a, { due: latest });
    }
    save();
    await Promise.all(starts);
    arm();
  }

  function arm() {
    clearTimer(tickTimer);
    tickTimer = null;
    if (!started) return;
    const dues = db.automations.map(nextOf).filter((d) => d !== null);
    const wait = dues.length ? Math.max(0, Math.min(...dues) - now()) : TICK_CAP_MS;
    tickTimer = setTimer(() => void tick(), Math.min(wait, TICK_CAP_MS));
  }

  const itemsOf = async (a, t) => {
    const dev = a.device ?? device;
    if (t.kind === "github" && t.event === "pull_request_opened") {
      const r = await connectors.action("github", "prs", { path: a.cwd }, dev);
      return (r.prs ?? []).filter((p) => !p.state || /^open/i.test(p.state)).map((p) => ({
        key: p.url ?? String(p.number), title: `#${p.number} ${p.title}`, url: p.url, repo: repoOfUrl(p.url), branch: p.baseRefName, actor: p.author?.login,
      }));
    }
    if (t.kind === "github") {
      // Every open issue or draft in the trigger's repo, or the automation's folder, not only those that involve me.
      const kind = t.event === "issue_opened" ? "issue" : "draft";
      const r = await connectors.action("github", "repoItems", { kind, ...(t.repo ? { repo: t.repo } : { path: a.cwd }) }, dev);
      return (r.items ?? []).filter((i) => (kind === "issue" ? i.kind === "issue" : i.kind === "pr" && i.draft))
        .map((i) => ({ key: i.url ?? i.id, title: `#${i.number} ${i.title}`, url: i.url, repo: i.repo ?? repoOfUrl(i.url), actor: i.author }));
    }
    // Linear lists the most recently updated issues, so an old issue that was edited shows up too; only one created
    // since the last poll is new. The first poll after an upgrade has no last poll and fires nothing.
    const since = a.polledAt ?? Infinity;
    const r = await connectors.action("linear", "issues", { mine: false }, dev);
    return (r.issues ?? []).filter((i) => Date.parse(i.createdAt) >= since)
      .map((i) => ({ key: i.url ?? i.id, title: `${i.identifier ? `${i.identifier} ` : ""}${i.title}`, url: i.url, actor: [i.author, i.authorName].filter(Boolean) }));
  };

  async function poll() {
    next: for (const a of db.automations) {
      if (!a.enabled) continue;
      const gen = a.gen;
      const polledAt = now();
      let failure = null;
      for (const t of a.triggers.filter((x) => x.kind !== "time")) {
        let items;
        try { items = (await itemsOf(a, t)).filter((i) => matches(t, i)); } catch (err) { items = null; failure ??= err; }
        if (!db.automations.includes(a) || !a.enabled || a.gen !== gen) continue next;
        if (!items) continue;
        const key = (i) => `${t.id}|${i.key}`;
        if (!a.seeded.includes(t.id)) { a.seeded.push(t.id); a.seen = [...a.seen, ...items.map(key)].slice(-MAX_SEEN); continue; }
        for (const item of items.filter((i) => !a.seen.includes(key(i)))) {
          if (active(a)) break;
          a.seen = [...a.seen, key(item)].slice(-MAX_SEEN);
          fire(a, { source: { title: item.title, url: item.url }, event: t.event });
        }
      }
      a.lastError = failure ? failure.message : null;
      if (!failure) a.polledAt = polledAt;
    }
    save();
    await Promise.all(starts);
  }

  const armPoll = () => {
    pollTimer = setTimer(() => { poll().catch(() => {}).finally(() => { if (started) armPoll(); }); }, POLL_MS);
  };

  const api = {
    list: () => db.automations.map(view),

    create(body, dev = device) {
      if (db.automations.length >= MAX_AUTOMATIONS) throw fail(409, `at most ${MAX_AUTOMATIONS} automations`);
      const a = { id: uid(), ...clean(body, [], uid), device: dev, gen: 0, created: new Date(now()).toISOString(), lastDue: now(), seen: [], seeded: [], lastError: null };
      db.automations.push(a);
      save(); arm();
      return view(a);
    },

    update(id, patch) {
      const a = find(id);
      const merged = { ...a, ...patch };
      if (!("triggers" in patch) && ("trigger" in patch || "schedule" in patch)) delete merged.triggers;
      const next = clean(merged, a.triggers, uid);
      const timeOf = (x) => JSON.stringify(x.triggers.filter((t) => t.kind === "time"));
      if (next.enabled && !a.enabled || timeOf(next) !== timeOf(a)) a.lastDue = now();
      const before = new Map(a.triggers.map((t) => [t.id, JSON.stringify(t)]));
      const after = new Map(next.triggers.map((t) => [t.id, JSON.stringify(t)]));
      const drop = new Set([...before.keys()].filter((id) => before.get(id) !== after.get(id)));
      if (drop.size) {
        a.seen = a.seen.filter((k) => !drop.has(k.slice(0, k.indexOf("|"))));
        a.seeded = a.seeded.filter((id) => !drop.has(id));
        a.lastError = null;
        a.gen = (a.gen ?? 0) + 1;
      }
      Object.assign(a, next);
      save(); arm();
      return view(a);
    },

    remove(id) {
      const a = find(id);
      for (const r of runsOf(a)) if (ACTIVE.has(r.status)) end(r, "cancelled", "automation deleted");
      db.automations = db.automations.filter((x) => x !== a);
      for (const r of runsOf(a)) forget(r);
      db.runs = db.runs.filter((r) => r.automationId !== id);
      save(); arm();
    },

    async runNow(id) {
      const a = find(id);
      if (stopping) throw fail(503, "shutting down");
      const p = fire(a);
      if (!p) throw fail(409, "a run is already in progress");
      return p;
    },

    cancel(runId) {
      const run = findRun(runId);
      if (!ACTIVE.has(run.status)) throw fail(409, "run is not active");
      end(run, "cancelled", "cancelled");
      return run;
    },

    runs: (id) => runsOf(find(id)).map(runView).reverse(),
    allRuns: (limit = 50) => db.runs.slice(-limit).map(runView).reverse(),
    tick,
    poll,

    start() {
      started = true;
      stopping = false;
      for (const r of db.runs) if (ACTIVE.has(r.status) && !live.has(r.id)) {
        Object.assign(r, { status: "failed", error: "server restarted", endedAt: new Date(now()).toISOString() });
        // Nobody watches a cloud session after a restart, so it stops instead of running past its timeout.
        if (r.cloudId) remote?.stop(r.cloudId).catch(() => {});
      }
      save();
      armPoll();
      void poll().catch(() => {});
      return tick();
    },

    stop() {
      started = false;
      stopping = true;
      clearTimer(tickTimer); clearTimer(pollTimer);
      for (const l of live.values()) { clearTimer(l.timeout); clearTimer(l.approval); l.unsub?.(); }
      live.clear();
      for (const r of db.runs) if (r.status === "pending") end(r, "cancelled", "server stopping");
      return Promise.all([...starts, ...cleanups]);
    },

    /** Chats of runs nobody needs to see: Canopy ids and Claude session ids. */
    hiddenSessions() {
      const ids = db.runs.filter(quietChat).map((r) => r.sessionId);
      const claudeOf = new Map(ids.length ? sessions.list().map((s) => [s.id, s.claudeSessionId]) : []);
      return { ids, claudeIds: [...ids.map((id) => claudeOf.get(id)).filter(Boolean), ...db.gone] };
    },
    /** Canopy ids of every run's chat. A habit is a run even though Canopy started it. */
    runSessions: () => new Set(db.runs.map((r) => r.sessionId).filter(Boolean)),

    handle(req, res, url, { json, readBody, device: dev }) {
      const m = /^\/api\/(automations|automation-runs)(?:\/([^/]+)(?:\/(run|runs|cancel))?)?$/.exec(url.pathname);
      if (!m) return false;
      const [, root, id, action] = m;
      const { method } = req;
      const reply = (code, fn) => Promise.resolve().then(fn).then((v) => json(res, code, v), (err) => json(res, err.status ?? 500, { error: err.message }));
      if (root === "automation-runs") {
        if (!id && method === "GET") {
          const n = Number(url.searchParams.get("limit"));
          reply(200, () => ({ runs: api.allRuns(Number.isInteger(n) && n > 0 ? Math.min(n, MAX_RUNS) : 50) }));
        } else if (action === "cancel" && method === "POST") reply(200, () => api.cancel(id));
        else return false;
      } else if (!id) {
        // Schedules run on this server's clock, so the editor labels times with this server's zone.
        if (method === "GET") reply(200, () => ({ automations: api.list(), max: MAX_AUTOMATIONS, events: EVENTS, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
        else if (method === "POST") readBody(req, res, (b) => reply(201, () => api.create(b, dev)));
        else return false;
      } else if (!action) {
        if (method === "PATCH") readBody(req, res, (b) => reply(200, () => api.update(id, b)));
        else if (method === "DELETE") reply(200, () => { api.remove(id); return { ok: true }; });
        else return false;
      } else if (action === "run" && method === "POST") reply(202, () => api.runNow(id));
      else if (action === "runs" && method === "GET") reply(200, () => ({ runs: api.runs(id) }));
      else return false;
      return true;
    },
  };
  return api;
}
