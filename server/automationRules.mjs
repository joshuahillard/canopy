import { fail } from "./http.mjs";
import { SESSION_MODES } from "./claudeAdapter.mjs";

export const EVENTS = {
  github: ["pull_request_opened", "draft_opened", "issue_opened"],
  linear: ["issue_created"],
};

const MAX_TRIGGERS = 8;
const MINUTE = 60_000;
const DEFAULT_GRACE = 120;
const MAX_GRACE = 10080;
const UNSUPPORTED = new Set(["jira", "gitlab", "azuredevops"]);
const SCHEDULES = new Set(["hourly", "daily", "weekdays", "weekly"]);
const WORKSPACES = new Set(["current", "worktree", "existing"]);
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const MISSING_CONNECTOR = "there is no connector in Canopy";

const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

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

export const scheduleOf = (t) => ({ kind: t.scheduleKind, minute: t.minute, time: t.time, dayOfWeek: t.dayOfWeek });
const legacySchedule = (t) => (t.scheduleKind === "hourly" ? { kind: "hourly", minute: t.minute }
  : t.scheduleKind === "weekly" ? { kind: "weekly", dayOfWeek: t.dayOfWeek, time: t.time } : { kind: t.scheduleKind, time: t.time });
export const timeTriggers = (a) => a.triggers.filter((t) => t.kind === "time");
export const eventTriggers = (a) => a.triggers.filter((t) => t.kind !== "time");

export function mirror(a) {
  const ev = eventTriggers(a)[0];
  const t = timeTriggers(a)[0];
  a.trigger = ev ? (ev.kind === "github" ? { kind: "github", event: "pr" } : { kind: ev.kind }) : { kind: "time" };
  a.schedule = t ? legacySchedule(t) : null;
}

const baseTrigger = (id, over) => ({ id, kind: "time", event: "schedule", scheduleKind: "daily", minute: 0, time: "09:00", dayOfWeek: 1, repo: "", branch: "", actor: "", ...over });

function cleanTrigger(raw, uid, events = {}) {
  if (!raw || typeof raw !== "object") throw fail(400, "Each trigger must be an object.");
  const kind = raw.kind;
  if (UNSUPPORTED.has(kind)) throw fail(400, `${kind} triggers are not supported: ${MISSING_CONNECTOR}.`);
  if (kind !== "time" && !Object.hasOwn(EVENTS, kind) && !Object.hasOwn(events, kind)) throw fail(400, "unknown trigger");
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
  if (!(EVENTS[kind] ?? Object.keys(events[kind])).includes(event)) throw fail(400, `Unknown ${kind} event.`);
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

// events: { connectorId: { eventName: action } } from the connector registry, for triggers beyond github and linear.
export function clean(input, existingTriggers, uid, events) {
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
  const triggers = raw.map((t) => cleanTrigger(t, uid, events));
  if (new Set(triggers.map((t) => t.id)).size !== triggers.length) throw fail(400, "Trigger ids must be unique.");
  return {
    name, description, prompt, cwd, model: opt(input.model, "Model"), agent: opt(input.agent, "Agent"), canopy: opt(input.canopy, "Canopy"),
    mode, workspace, missedRunGraceMinutes: grace, triggers, enabled: input.enabled !== false,
  };
}

export function migrate(a) {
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

const ATTENTION = [
  /\bAPI Error\b/i, /\brefused\b/i, /(?<!not |no |nothing |never )\bblocked\b/i, /\bnot authorized\b|\bunauthorized\b/i,
  /\bpermission denied\b/i, /\blogin (?:has )?expired\b/i, /\bcould(?: not|n't) (?:reach|read|access)\b/i, /\bwent to sleep\b/i,
  /\bneeds? (?:to )?sign(?:-| )in\b|\bsign(?:-| )in again\b|\bre-?authori[sz]/i,
];

/** The first or last line of a run's report when it says a source was blocked or the API failed, else null. */
export function attentionOf(text) {
  const lines = String(text ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  return [lines[0], lines.at(-1)].find((l) => l && ATTENTION.some((re) => re.test(l))) ?? null;
}

export { MINUTE };
