import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { writeAtomic } from "./jsonFile.mjs";
import { SESSION_MODES } from "./claudeAdapter.mjs";
import { platform } from "./platform.mjs";

export const SENTINEL = "NOTHING_TO_REPORT";
export const EVENTS = {
  github: ["pull_request_opened", "draft_opened", "issue_opened"],
  linear: ["issue_created"],
};

const MAX_AUTOMATIONS = 20;
const MAX_TRIGGERS = 8;
const MAX_RUNS = 200;
const MAX_SEEN = 500;
const MAX_GONE = 1000;
const DEFAULT_GRACE = 120;
const MAX_GRACE = 10080;
const MINUTE = 60_000;
const BUDGET = 60 * MINUTE;
const APPROVAL_LIMIT = 12 * 60 * MINUTE;
const POLL_EVERY = 5 * MINUTE;
const CLOUD_EVERY = 30_000;
const TICK_CAP = MINUTE;
const ACTIVE = new Set(["pending", "running", "waiting"]);
const UNSUPPORTED = new Set(["jira", "gitlab", "azuredevops"]);
const SCHEDULES = new Set(["hourly", "daily", "weekdays", "weekly"]);
const WORKSPACES = new Set(["current", "worktree", "existing"]);
const repoOfUrl = (url) => /^https:\/\/github\.com\/([^/]+\/[^/]+)\//.exec(url ?? "")?.[1];
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const MISSING_CONNECTOR = "there is no connector in Canopy";

const fail = (status, message) => Object.assign(new Error(message), { status });
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

function runGit(args, cwd) {
  return new Promise((resolve) => {
    execFile("git", args, { cwd, windowsHide: true, timeout: 60_000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout: String(stdout ?? ""), stderr: String(stderr ?? err?.message ?? "") });
    });
  });
}

/** First due time strictly after afterMs, in the server's local time. */
export function nextDue(schedule, afterMs) {
  if (!schedule) return null;
  if (schedule.kind === "hourly") {
    if (!isInt(schedule.minute, 0, 59)) return null;
    let t = Math.floor(afterMs / MINUTE) * MINUTE + MINUTE;
    for (let i = 0; i < 120; i++, t += MINUTE) if (new Date(t).getMinutes() === schedule.minute) return t;
    return null;
  }
  if (!["daily", "weekdays", "weekly"].includes(schedule.kind) || !CLOCK.test(schedule.time ?? "")) return null;
  const [hh, mm] = schedule.time.split(":").map(Number);
  const from = new Date(afterMs);
  for (let i = 0; i < 9; i++) {
    const cand = new Date(from.getFullYear(), from.getMonth(), from.getDate() + i, hh, mm, 0, 0);
    const dow = cand.getDay();
    if (schedule.kind === "weekdays" && (dow === 0 || dow === 6)) continue;
    if (schedule.kind === "weekly" && dow !== schedule.dayOfWeek) continue;
    if (cand.getTime() > afterMs) return cand.getTime();
  }
  return null;
}

const scheduleOf = (t) => ({ kind: t.scheduleKind, minute: t.minute, time: t.time, dayOfWeek: t.dayOfWeek });
const legacySchedule = (t) => (t.scheduleKind === "hourly" ? { kind: "hourly", minute: t.minute }
  : t.scheduleKind === "weekly" ? { kind: "weekly", dayOfWeek: t.dayOfWeek, time: t.time } : { kind: t.scheduleKind, time: t.time });
const timeTriggers = (a) => a.triggers.filter((t) => t.kind === "time");
const eventTriggers = (a) => a.triggers.filter((t) => t.kind !== "time");

function mirror(a) {
  const ev = eventTriggers(a)[0];
  const t = timeTriggers(a)[0];
  a.trigger = ev ? (ev.kind === "github" ? { kind: "github", event: "pr" } : { kind: ev.kind }) : { kind: "time" };
  a.schedule = t ? legacySchedule(t) : null;
}

const baseTrigger = (id, over) => ({ id, kind: "time", event: "schedule", scheduleKind: "daily", minute: 0, time: "09:00", dayOfWeek: 1, repo: "", branch: "", actor: "", ...over });

function cleanTrigger(raw, uid) {
  if (!raw || typeof raw !== "object") throw fail(400, "Each trigger must be an object.");
  const kind = raw.kind;
  if (UNSUPPORTED.has(kind)) throw fail(400, `${kind} triggers are not supported: ${MISSING_CONNECTOR}.`);
  if (kind !== "time" && !EVENTS[kind]) throw fail(400, "unknown trigger");
  const id = typeof raw.id === "string" && raw.id && raw.id.length <= 100 ? raw.id : uid();
  if (kind === "time") {
    const sk = raw.scheduleKind;
    if (!SCHEDULES.has(sk)) throw fail(400, "A time trigger needs a schedule: hourly, daily, weekdays or weekly.");
    const out = baseTrigger(id, { scheduleKind: sk });
    if (sk === "hourly") {
      if (!isInt(raw.minute, 0, 59)) throw fail(400, "Minute must be a whole number from 0 to 59.");
      out.minute = raw.minute;
      if (CLOCK.test(raw.time ?? "")) out.time = raw.time;
    } else {
      if (!CLOCK.test(raw.time ?? "")) throw fail(400, "Time must look like HH:MM.");
      out.time = raw.time;
      if (isInt(raw.minute, 0, 59)) out.minute = raw.minute;
    }
    if (sk === "weekly") {
      if (!isInt(raw.dayOfWeek, 0, 6)) throw fail(400, "Weekday must be 0 (Sunday) to 6 (Saturday).");
      out.dayOfWeek = raw.dayOfWeek;
    } else if (isInt(raw.dayOfWeek, 0, 6)) out.dayOfWeek = raw.dayOfWeek;
    return out;
  }
  let event = raw.event;
  if (kind === "github" && event === "pr") event = "pull_request_opened";
  if (kind === "linear" && event == null) event = "issue_created";
  if (!EVENTS[kind].includes(event)) throw fail(400, `Unknown ${kind} event.`);
  const text = (v, max, name) => {
    if (v == null) return "";
    if (typeof v !== "string" || v.length > max) throw fail(400, `${name} must be text up to ${max} characters.`);
    return v.trim();
  };
  return baseTrigger(id, { kind, event, repo: text(raw.repo, 200, "Repository"), branch: text(raw.branch, 200, "Branch"), actor: text(raw.actor, 100, "Actor") });
}

function legacyToTriggers(body, existing, uid) {
  const kind = body.trigger?.kind ?? "time";
  const keep = existing.find((t) => t.kind === kind)?.id;
  if (kind === "time") {
    const s = body.schedule;
    if (!s || typeof s !== "object") throw fail(400, "A schedule is required.");
    return [{ id: keep, kind: "time", scheduleKind: s.kind, minute: s.minute, time: s.time, dayOfWeek: s.dayOfWeek }];
  }
  return [{ id: keep, kind, event: body.trigger.event ?? (kind === "github" ? "pr" : undefined) }];
}

function clean(input, existingTriggers, uid) {
  const str = (v, name, max, required) => {
    if (v == null || v === "") { if (required) throw fail(400, `${name} is required.`); return ""; }
    if (typeof v !== "string" || v.length > max || (required && !v.trim())) throw fail(400, `${name} must be text up to ${max} characters.`);
    return v.trim();
  };
  const name = str(input.name, "Name", 100, true);
  const prompt = str(input.prompt, "Prompt", 20000, true);
  const cwd = str(input.cwd, "Project folder", 1000, true);
  const description = str(input.description, "Description", 2000, false);
  const opt = (v, n) => (str(v, n, 100, false) || null);
  const mode = input.mode ?? "acceptEdits";
  if (!SESSION_MODES.includes(mode)) throw fail(400, "Unknown permission mode.");
  const wm = input.workspace?.mode ?? "current";
  if (!WORKSPACES.has(wm)) throw fail(400, "Unknown workspace mode.");
  const workspace = wm === "existing" ? { mode: wm, path: str(input.workspace.path, "Worktree path", 1000, true) } : { mode: wm };
  const grace = input.missedRunGraceMinutes ?? DEFAULT_GRACE;
  if (!isInt(grace, 0, MAX_GRACE)) throw fail(400, `Missed-run grace must be a whole number from 0 to ${MAX_GRACE}.`);
  const raw = Array.isArray(input.triggers) ? input.triggers : (input.trigger || input.schedule ? legacyToTriggers(input, existingTriggers, uid) : null);
  if (!raw || raw.length < 1 || raw.length > MAX_TRIGGERS) throw fail(400, `An automation needs 1 to ${MAX_TRIGGERS} triggers.`);
  const triggers = raw.map((t) => cleanTrigger(t, uid));
  if (new Set(triggers.map((t) => t.id)).size !== triggers.length) throw fail(400, "Trigger ids must be unique.");
  return {
    name, description, prompt, cwd, model: opt(input.model, "Model"), agent: opt(input.agent, "Agent"), canopy: opt(input.canopy, "Canopy"),
    mode, workspace, missedRunGraceMinutes: grace, triggers, enabled: input.enabled !== false,
  };
}

function migrate(a) {
  a.missedRunGraceMinutes ??= DEFAULT_GRACE;
  a.seen ??= [];
  a.device ??= "local";
  a.gen ??= 0;
  a.lastError ??= null;
  if (!Array.isArray(a.triggers)) {
    const triggers = [];
    const seeded = [];
    try {
      if ((a.trigger?.kind ?? "time") === "time") {
        const s = a.schedule;
        triggers.push(cleanTrigger({ id: `${a.id}-time`, kind: "time", scheduleKind: s?.kind, minute: s?.minute, time: s?.time, dayOfWeek: s?.dayOfWeek }, () => `${a.id}-time`));
      } else {
        const id = `${a.id}-event`;
        triggers.push(cleanTrigger({ id, kind: a.trigger.kind, event: a.trigger.event ?? (a.trigger.kind === "github" ? "pr" : undefined) }, () => id));
        a.seen = a.seen.map((k) => `${id}|${k}`);
        if (a.polled) seeded.push(id);
      }
    } catch { /* invalid legacy data leaves no triggers */ }
    a.triggers = triggers;
    a.seeded = seeded;
  }
  a.seeded ??= [];
  delete a.polled;
  mirror(a);
  return a;
}

export function createAutomations({
  file, sessions, connectors, remote, now = Date.now, uid = randomUUID, git = runGit,
  setTimer = (fn, ms) => setTimeout(fn, ms).unref?.() ?? 0, clearTimer = clearTimeout, cfg = {},
} = {}) {
  const worktreesDir = cfg.worktreesDir ?? platform.dataPath("automation-worktrees");
  const timer = (fn, ms) => setTimer(fn, ms);
  let data = { automations: [], runs: [], gone: [] };
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    data = { automations: Array.isArray(raw.automations) ? raw.automations : [], runs: Array.isArray(raw.runs) ? raw.runs : [], gone: Array.isArray(raw.gone) ? raw.gone : [] };
  } catch { /* missing or corrupt file starts empty */ }
  data.automations.forEach(migrate);
  for (const r of data.runs) {
    r.trigger ??= r.source ? "event" : "scheduled";
    r.event ??= null;
    if (r.status === "done" && !r.posted) r.skipped = true;
  }

  const live = new Map();
  const inflight = new Set();
  let stopping = false;
  let started = false;
  let tickTimer = null;
  let pollTimer = null;

  const save = () => {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      writeAtomic(file, JSON.stringify(data));
    } catch (err) { console.error("automations: save failed:", err.message); }
  };
  const track = (p) => { inflight.add(p); p.finally(() => inflight.delete(p)); return p; };
  const iso = (ms = now()) => new Date(ms).toISOString();
  const find = (id) => data.automations.find((a) => a.id === id) ?? (() => { throw fail(404, "No such automation."); })();
  const activeRun = (id) => data.runs.find((r) => r.automationId === id && ACTIVE.has(r.status));
  const hidden = (r) => r.sessionId && !r.posted && !r.needsInput;

  function nextOf(a) {
    if (!a.enabled) return null;
    const times = timeTriggers(a).map((t) => nextDue(scheduleOf(t), a.lastDue)).filter((n) => n != null);
    return times.length ? iso(Math.min(...times)) : null;
  }
  const lastRunOf = (a) => { for (let i = data.runs.length - 1; i >= 0; i--) if (data.runs[i].automationId === a.id) return data.runs[i]; return null; };
  const view = (a) => {
    const { lastDue, seen, seeded, polledAt, ...rest } = a;
    return { ...rest, nextDue: nextOf(a), lastRun: lastRunOf(a) };
  };

  const claudeIdOf = (r) => {
    if (r.claudeSessionId || !r.sessionId) return r.claudeSessionId ?? null;
    try { r.claudeSessionId = sessions.list().find((s) => s.id === r.sessionId)?.claudeSessionId ?? null; } catch { /* chat already gone */ }
    return r.claudeSessionId;
  };
  function dropChat(r) {
    if (!hidden(r)) return;
    const cid = claudeIdOf(r);
    if (cid && !data.gone.includes(cid)) data.gone.push(cid);
    data.gone = data.gone.slice(-MAX_GONE);
    try { sessions.remove(r.sessionId); } catch { /* already removed */ }
  }

  // ---- runs

  function newRun(a, over) {
    const r = {
      id: uid(), automationId: a.id, status: "pending", reason: over.trigger, due: null, source: null, trigger: "manual", event: null,
      startedAt: iso(), endedAt: null, sessionId: null, claudeSessionId: null, cwd: a.cwd, repo: null, base: null, branch: null,
      posted: false, needsInput: false, summary: "", error: null, ...over,
    };
    data.runs.push(r);
    while (data.runs.length > MAX_RUNS) {
      const i = data.runs.findIndex((x) => !ACTIVE.has(x.status));
      if (i < 0) break;
      dropChat(data.runs[i]);
      data.runs.splice(i, 1);
    }
    return r;
  }

  const clearLive = (h) => { for (const k of ["timeout", "approval", "cloud"]) if (h[k] != null) { clearTimer(h[k]); h[k] = null; } };

  function cleanupWorktree(r) {
    if (!r.branch || !r.repo) return;
    track((async () => {
      const gone = await git(["worktree", "remove", r.cwd], r.repo);
      if (gone.code !== 0) { r.kept = true; save(); return; }
      const count = await git(["rev-list", "--count", `${r.base}..${r.branch}`], r.repo);
      if (count.code === 0 && count.stdout.trim() === "0") await git(["branch", "-D", r.branch], r.repo);
    })());
  }

  function endRun(r, status, error = null) {
    if (!ACTIVE.has(r.status)) return;
    const h = live.get(r.id);
    if (h) { clearLive(h); h.unsub?.(); live.delete(r.id); }
    const text = (h?.text ?? []).join("\n\n");
    const quiet = h?.quiet ?? false;
    r.status = status;
    r.error = error;
    r.endedAt = iso();
    r.posted = text.trim() !== "" && !quiet;
    r.summary = text.slice(0, 500);
    if (status === "done" && !r.posted) r.skipped = true;
    claudeIdOf(r);
    if (r.sessionId) { try { sessions.stop(r.sessionId); } catch { /* already stopped */ } }
    if (r.cloudId && remote && (status !== "done" || quiet)) Promise.resolve().then(() => remote.stop(r.cloudId)).catch(() => {});
    cleanupWorktree(r);
    save();
  }

  function armTimeout(r, h, ms) {
    h.left = ms;
    h.since = now();
    h.timeout = timer(() => endRun(r, "failed", "timed out"), ms);
  }

  function onEvent(r, h, ev) {
    if (!ACTIVE.has(r.status) || !ev) return;
    if (ev.type === "assistant_text" && typeof ev.text === "string") {
      if (ev.text.trim() === SENTINEL) h.quiet = true;
      if (ev.text.trim()) h.text.push(ev.text);
    } else if (ev.type === "error") h.err = ev.message ?? "chat error";
    else if (ev.type === "end") { if (ev.code) endRun(r, "failed", h.err ?? `Claude exited with code ${ev.code}`); }
    else if (ev.type === "status") {
      if (ev.status === "waiting" && r.status === "running") {
        r.status = "waiting";
        r.needsInput = true;
        clearTimer(h.timeout);
        h.timeout = null;
        h.left -= now() - h.since;
        h.approval = timer(() => endRun(r, "cancelled", "approval timed out"), APPROVAL_LIMIT);
        save();
      } else if (ev.status === "running" && r.status === "waiting") {
        r.status = "running";
        clearTimer(h.approval);
        h.approval = null;
        armTimeout(r, h, Math.max(h.left, 1000));
        save();
      } else if (ev.status === "idle") endRun(r, "done");
      else if (ev.status === "error") endRun(r, "failed", h.err ?? "The chat stopped with an error.");
      else if (ev.status === "stopped") endRun(r, "cancelled", "stopped");
    }
  }

  const promptFor = (a, source) => `${a.prompt}${source ? `\n\nTriggered by:\n${source.title}\n${source.url}` : ""}\n\nIf there is nothing worth reporting, reply with exactly ${SENTINEL}.`;

  async function launch(a, r) {
    const gone = () => !ACTIVE.has(r.status);
    try {
      const prompt = promptFor(a, r.source);
      if (a.agent) {
        if (!remote) throw new Error("Cloud agents are not set up on this server.");
        const prev = data.runs.findLast((x) => x.automationId === a.id && x.cloudId && x.id !== r.id);
        if (prev) await Promise.resolve().then(() => remote.stop(prev.cloudId)).catch(() => {});
        const cloud = await remote.start(a.agent, { prompt, cwd: a.cwd, automationId: a.id });
        r.cloudId = cloud.id;
        r.account = cloud.account;
        if (gone()) { remote.stop(cloud.id).catch(() => {}); return; }
        r.status = "running";
        const h = { text: [], quiet: false };
        live.set(r.id, h);
        armTimeout(r, h, BUDGET);
        const poll = async () => {
          h.cloud = null;
          try {
            const s = await remote.poll(cloud.id);
            if (!ACTIVE.has(r.status)) return;
            if (s.url) r.url = s.url;
            if (s.state === "done") { if (s.text) { h.text.push(s.text); if (s.text.trim() === SENTINEL) h.quiet = true; } endRun(r, "done"); return; }
            if (s.state === "ended") { endRun(r, "failed", "The cloud session ended before it answered."); return; }
          } catch { /* try again next time */ }
          if (ACTIVE.has(r.status) && live.has(r.id)) h.cloud = timer(poll, CLOUD_EVERY);
        };
        h.cloud = timer(poll, CLOUD_EVERY);
        save();
        return;
      }
      let cwd = a.cwd;
      if (a.workspace?.mode === "existing") cwd = a.workspace.path;
      else if (a.workspace?.mode === "worktree") {
        const wt = path.join(worktreesDir, r.id);
        const branch = `canopy-auto/${r.id.slice(0, 8)}`;
        await git(["worktree", "prune"], a.cwd);
        const head = await git(["rev-parse", "HEAD"], a.cwd);
        if (head.code !== 0) throw new Error(head.stderr.trim() || "git rev-parse failed");
        r.base = head.stdout.trim();
        r.repo = a.cwd;
        const add = await git(["worktree", "add", "-b", branch, wt], a.cwd);
        if (add.code !== 0) throw new Error(add.stderr.trim() || "git worktree add failed");
        r.cwd = wt;
        r.branch = branch;
        if (gone()) { cleanupWorktree(r); return; }
        cwd = wt;
      }
      if (gone()) return;
      r.cwd = cwd;
      const made = sessions.create({ cwd, ...(a.model ? { model: a.model } : {}), prompt, title: a.name, mode: a.mode, device: a.device });
      r.sessionId = made.id;
      const h = { text: [], quiet: false };
      live.set(r.id, h);
      h.unsub = sessions.subscribe(made.id, (ev) => onEvent(r, h, ev));
      r.status = "running";
      armTimeout(r, h, BUDGET);
      save();
      if (made.status === "error") endRun(r, "failed", "The chat could not start.");
    } catch (err) {
      endRun(r, "failed", err.message || String(err));
    }
  }

  function startRun(a, over) {
    const r = newRun(a, over);
    save();
    return track(launch(a, r)).then(() => r);
  }

  async function runNow(id) {
    if (stopping) throw fail(503, "Canopy is shutting down.");
    const a = find(id);
    if (activeRun(id)) throw fail(409, "This automation is already running.");
    return startRun(a, { trigger: "manual" });
  }

  function cancel(runId) {
    const r = data.runs.find((x) => x.id === runId) ?? (() => { throw fail(404, "No such run."); })();
    if (!ACTIVE.has(r.status)) throw fail(409, "This run is not active.");
    endRun(r, "cancelled");
    return r;
  }

  // ---- time triggers

  function dueNow(a, t) {
    let cursor = a.lastDue;
    let latest = null;
    for (;;) {
      const next = Math.min(...timeTriggers(a).map((x) => nextDue(scheduleOf(x), cursor) ?? Infinity));
      if (!(next <= t)) break;
      latest = cursor = next;
    }
    return latest;
  }

  async function tick() {
    const t = now();
    const fires = [];
    for (const a of data.automations) {
      if (!a.enabled) continue;
      const due = dueNow(a, t);
      if (due == null) continue;
      a.lastDue = due;
      const base = { trigger: "scheduled", due: iso(due) };
      if (t - due > Math.max(a.missedRunGraceMinutes * MINUTE, MINUTE)) {
        newRun(a, { ...base, status: "cancelled", error: "missed", endedAt: iso() });
      } else if (activeRun(a.id)) {
        newRun(a, { ...base, status: "cancelled", error: "previous run still going", endedAt: iso() });
      } else if (!stopping) fires.push([a, base]);
    }
    save();
    await Promise.all(fires.map(([a, base]) => startRun(a, base)));
    arm();
  }

  function arm() {
    if (!started) return;
    if (tickTimer != null) clearTimer(tickTimer);
    const t = now();
    const dues = data.automations.filter((a) => a.enabled).map((a) => nextOf(a)).filter(Boolean).map((s) => Date.parse(s));
    const wait = dues.length ? Math.min(Math.max(Math.min(...dues) - t, 1000), TICK_CAP) : TICK_CAP;
    tickTimer = timer(() => { tickTimer = null; void tick(); }, wait);
  }

  // ---- event triggers

  const lower = (v) => String(v ?? "").toLowerCase();
  const CARRIES = { pull_request_opened: ["repo", "branch", "actor"], issue_opened: ["repo", "actor"], draft_opened: ["repo", "actor"], issue_created: ["actor"] };

  function matches(trg, item) {
    for (const f of CARRIES[trg.event] ?? []) {
      const want = lower(trg[f]);
      if (!want) continue;
      const have = [item[f]].flat().filter(Boolean).map(lower);
      if (!have.includes(want)) return false;
    }
    return true;
  }

  async function fetchItems(a, trg) {
    const ask = async (id, op, args) => {
      if (!connectors) throw new Error("No connectors are available.");
      return connectors.action(id, op, args, a.device);
    };
    if (trg.event === "pull_request_opened") {
      const { prs = [] } = (await ask("github", "prs", { path: a.cwd })) ?? {};
      return prs.filter((p) => !p.state || p.state === "OPEN").map((p) => ({
        key: String(p.url ?? p.number), title: `#${p.number} ${p.title}`, url: p.url ?? "",
        repo: repoOfUrl(p.url), branch: p.baseRefName, actor: p.author?.login,
      }));
    }
    if (trg.kind === "github") {
      const kind = trg.event === "draft_opened" ? "draft" : "issue";
      const { items = [] } = (await ask("github", "repoItems", trg.repo ? { kind, repo: trg.repo } : { kind, path: a.cwd })) ?? {};
      return items.filter((i) => (kind === "issue" ? i.kind === "issue" : i.kind === "pr" && i.draft)).map((i) => ({
        key: String(i.url ?? i.id), title: `#${i.number} ${i.title}`, url: i.url ?? "", repo: i.repo ?? repoOfUrl(i.url), actor: i.author,
      }));
    }
    const { issues = [] } = (await ask("linear", "issues", { mine: false })) ?? {};
    return issues.map((i) => ({
      key: String(i.url ?? i.id), title: i.identifier ? `${i.identifier} ${i.title}` : String(i.title), url: i.url ?? "",
      actor: [i.author, i.authorName], createdAt: i.createdAt ? Date.parse(i.createdAt) : null,
    }));
  }

  async function pollOne(a) {
    const gen = a.gen;
    const startedAt = now();
    const results = [];
    let error = null;
    for (const trg of eventTriggers(a)) {
      try { results.push([trg, await fetchItems(a, trg)]); } catch (err) { error ??= err.message || String(err); }
    }
    if (!data.automations.includes(a) || !a.enabled || a.gen !== gen) return;
    let waiting = false;
    for (const [trg, items] of results) {
      const key = (i) => `${trg.id}|${i.key}`;
      if (!a.seeded.includes(trg.id)) {
        a.seeded.push(trg.id);
        for (const i of items) a.seen.push(key(i));
        continue;
      }
      const fresh = items.filter((i) => !a.seen.includes(key(i)) && matches(trg, i)
        && (trg.kind !== "linear" || (a.polledAt != null && i.createdAt != null && i.createdAt >= a.polledAt)));
      for (const i of fresh) {
        if (activeRun(a.id) || stopping) { waiting = true; break; }
        a.seen.push(key(i));
        await startRun(a, { trigger: "event", event: trg.event, source: { title: i.title, url: i.url } });
        if (!data.automations.includes(a)) return;
      }
    }
    a.seen = a.seen.slice(-MAX_SEEN);
    a.lastError = error;
    if (!error && !waiting) a.polledAt = startedAt;
    save();
  }

  async function poll() {
    for (const a of [...data.automations]) {
      if (a.enabled && eventTriggers(a).length) await pollOne(a);
    }
  }

  // ---- public api

  function create(body, device = cfg.device ?? "local") {
    if (data.automations.length >= MAX_AUTOMATIONS) throw fail(409, `Up to ${MAX_AUTOMATIONS} automations are allowed.`);
    const a = { id: uid(), ...clean(body ?? {}, [], uid), device, gen: 0, created: iso(), lastDue: now(), seen: [], seeded: [], lastError: null };
    mirror(a);
    data.automations.push(a);
    save();
    arm();
    return view(a);
  }

  function update(id, patch) {
    const a = find(id);
    const current = { name: a.name, description: a.description, prompt: a.prompt, cwd: a.cwd, model: a.model, agent: a.agent, canopy: a.canopy,
      mode: a.mode, workspace: a.workspace, missedRunGraceMinutes: a.missedRunGraceMinutes, enabled: a.enabled, triggers: a.triggers };
    const input = { ...current, ...patch };
    if (!Array.isArray(patch.triggers) && (patch.trigger || patch.schedule)) delete input.triggers;
    const next = clean(input, a.triggers, uid);
    const times = (list) => JSON.stringify(list.filter((t) => t.kind === "time"));
    const enabling = next.enabled && !a.enabled;
    const retimed = times(next.triggers) !== times(a.triggers);
    const events = new Map(eventTriggers({ triggers: next.triggers }).map((t) => [t.id, JSON.stringify(t)]));
    const changed = eventTriggers(a).filter((t) => events.get(t.id) !== JSON.stringify(t));
    if (changed.length) {
      for (const t of changed) a.seen = a.seen.filter((k) => !k.startsWith(`${t.id}|`));
      a.seeded = a.seeded.filter((s) => !changed.some((t) => t.id === s));
      a.lastError = null;
      a.gen++;
    }
    Object.assign(a, next);
    if (enabling || retimed) a.lastDue = now();
    mirror(a);
    save();
    arm();
    return view(a);
  }

  function remove(id) {
    const a = find(id);
    for (const r of data.runs.filter((x) => x.automationId === id && ACTIVE.has(x.status))) endRun(r, "cancelled", "automation deleted");
    for (const r of data.runs.filter((x) => x.automationId === id)) dropChat(r);
    data.runs = data.runs.filter((r) => r.automationId !== id);
    data.automations = data.automations.filter((x) => x !== a);
    save();
    arm();
  }

  const runsOf = (pred, limit = Infinity) => data.runs.filter(pred).reverse().slice(0, limit);

  async function start() {
    stopping = false;
    started = true;
    for (const r of data.runs) {
      if (ACTIVE.has(r.status) && !live.has(r.id)) {
        r.status = "failed";
        r.error = "server restarted";
        r.endedAt = iso();
        if (r.cloudId && remote) Promise.resolve().then(() => remote.stop(r.cloudId)).catch(() => {});
      }
    }
    save();
    const armPoll = () => { pollTimer = timer(() => { poll().catch(() => {}).finally(() => { if (started) armPoll(); }); }, POLL_EVERY); };
    armPoll();
    void poll().catch(() => {});
    await tick();
  }

  function stop() {
    stopping = true;
    started = false;
    for (const t of [tickTimer, pollTimer]) if (t != null) clearTimer(t);
    tickTimer = pollTimer = null;
    for (const [id, h] of live) { clearLive(h); h.unsub?.(); live.delete(id); }
    for (const r of data.runs) if (r.status === "pending") endRun(r, "cancelled", "server stopping");
    return (async () => { while (inflight.size) await Promise.allSettled([...inflight]); })();
  }

  function handle(req, res, url, { json, readBody, device }) {
    const m = /^\/api\/(automations|automation-runs)(?:\/([^/]+)(?:\/(run|runs|cancel))?)?$/.exec(url.pathname);
    if (!m) return false;
    const [, area, id, action] = m;
    const method = req.method;
    const reply = (code, fn) => Promise.resolve().then(fn).then((v) => json(res, code, v), (err) => json(res, err.status ?? 500, { error: err.message }));
    if (area === "automations") {
      if (!id && method === "GET") reply(200, () => ({ automations: data.automations.map(view), max: MAX_AUTOMATIONS, events: EVENTS, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
      else if (!id && method === "POST") readBody(req, res, (b) => reply(201, () => create(b, device)));
      else if (id && !action && method === "PATCH") readBody(req, res, (b) => reply(200, () => update(id, b)));
      else if (id && !action && method === "DELETE") reply(200, () => { remove(id); return { ok: true }; });
      else if (id && action === "run" && method === "POST") reply(202, () => runNow(id));
      else if (id && action === "runs" && method === "GET") reply(200, () => ({ runs: (find(id), runsOf((r) => r.automationId === id)) }));
      else return false;
      return true;
    }
    if (!id && method === "GET") {
      const n = Number(url.searchParams.get("limit"));
      const limit = Number.isInteger(n) && n > 0 ? Math.min(n, MAX_RUNS) : 50;
      reply(200, () => ({ runs: runsOf(() => true, limit) }));
    } else if (id && action === "cancel" && method === "POST") reply(200, () => cancel(id));
    else return false;
    return true;
  }

  return {
    list: () => data.automations.map(view),
    create, update, remove, runNow, cancel, tick, poll, start, stop, handle,
    runs: (id) => runsOf((r) => r.automationId === id),
    allRuns: (limit = 50) => runsOf(() => true, limit),
    hiddenSessions() {
      const hiddenRuns = data.runs.filter(hidden);
      for (const r of hiddenRuns) claudeIdOf(r);
      return { ids: hiddenRuns.map((r) => r.sessionId), claudeIds: [...new Set([...data.gone, ...hiddenRuns.map((r) => r.claudeSessionId).filter(Boolean)])] };
    },
    runSessions: () => new Set(data.runs.map((r) => r.sessionId).filter(Boolean)),
  };
}
