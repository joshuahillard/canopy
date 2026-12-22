import fs from "node:fs";
import path from "node:path";
import { writeAtomic, readJson } from "./jsonFile.mjs";
import { endLine, parseLine } from "./eventLog.mjs";

const RANK = { fyi: 0, today: 1, now: 2 };
const ACTION_IDS = new Set(["open", "snooze", "done", "rerun", "fix", "draft"]);
const MAX_LINE = 3500;
const MAX_STATE = 5000;
const OPS = new Set(["read", "unread", "done", "undone", "snooze", "unsnooze"]);
const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
const str = (v, name, cap, required) => {
  if (v == null || v === "") { if (required) throw bad(`${name} is required`); return ""; }
  if (typeof v !== "string") throw bad(`${name} must be a string`);
  if (required && !v.trim()) throw bad(`${name} is required`);
  return v.slice(0, cap);
};
const iso = (v, name) => {
  const t = Date.parse(v);
  if (typeof v !== "string" || Number.isNaN(t)) throw bad(`${name} must be an ISO date`);
  return new Date(t).toISOString();
};

export function normalize(raw, now = Date.now) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw bad("event must be an object");
  const source = str(raw.source, "source", 80, true);
  const title = str(raw.title, "title", 200, true);
  const urgency = raw.urgency ?? "today";
  if (!(urgency in RANK)) throw bad("urgency must be now, today or fyi");
  const link = str(raw.link, "link", 1000);
  if (link && !/^((https?|file):\/\/|obsidian:\/\/open\?)/i.test(link)) throw bad("link must be an http, https, file or obsidian open URL");
  const sourceId = str(raw.sourceId, "sourceId", 200);
  const dedupeKey = str(raw.dedupeKey, "dedupeKey", 300) || link || `${source}:${sourceId}`;
  let actions;
  if (raw.actions == null) actions = ["open", "snooze", "done"].filter((id) => id !== "open" || link).map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1) }));
  else {
    if (!Array.isArray(raw.actions)) throw bad("actions must be an array");
    actions = raw.actions.map((a) => {
      if (!a || !ACTION_IDS.has(a.id)) throw bad("unknown action id");
      return { id: a.id, label: str(a.label, "label", 40, true), ...(a.approval ? { approval: true } : {}) };
    });
  }
  const ev = {
    source, sourceId, dedupeKey, urgency, title, body: str(raw.body, "body", 1500), link, actions,
    createdAt: raw.createdAt == null ? new Date(now()).toISOString() : iso(raw.createdAt, "createdAt"),
    ...(raw.expiresAt == null ? {} : { expiresAt: iso(raw.expiresAt, "expiresAt") }),
  };
  if (Buffer.byteLength(JSON.stringify(ev) + "\n") >= MAX_LINE) throw bad("event is too large");
  return ev;
}

export function createNotify({ queueFile, stateFile, now = Date.now }) {
  let chain = Promise.resolve();
  let repaired = false;

  const append = (raw) => {
    const ev = normalize(raw, now);
    chain = chain.then(async () => {
      await fs.promises.mkdir(path.dirname(queueFile), { recursive: true });
      if (!repaired) { await endLine(queueFile); repaired = true; }
      await fs.promises.appendFile(queueFile, JSON.stringify(ev) + "\n");
    });
    return chain.then(() => ev);
  };

  const events = () => {
    let text = "";
    try { text = fs.readFileSync(queueFile, "utf8"); } catch { return []; }
    return text.split("\n").filter(Boolean).flatMap((l) => parseLine(l).flatMap((r) => { try { return [normalize(r, now)]; } catch { return []; } }));
  };
  const readState = () => { const s = readJson(stateFile, null); return s && typeof s.items === "object" && s.items ? s.items : {}; };

  function setState({ dedupeKey, op, until }) {
    if (typeof dedupeKey !== "string" || !dedupeKey) throw bad("dedupeKey is required");
    if (!OPS.has(op)) throw bad("unknown op");
    const items = readState();
    const cur = { ...items[dedupeKey] };
    if (op === "read") cur.read = true;
    else if (op === "unread") delete cur.read;
    else if (op === "done") cur.done = now();
    else if (op === "undone") delete cur.done;
    else if (op === "unsnooze") delete cur.snoozedUntil;
    else {
      const t = Date.parse(until);
      if (Number.isNaN(t) || t <= now()) throw bad("until must be a future ISO date");
      cur.snoozedUntil = t;
    }
    delete items[dedupeKey];
    if (Object.keys(cur).length) items[dedupeKey] = cur;
    for (const k of Object.keys(items).slice(0, Math.max(0, Object.keys(items).length - MAX_STATE))) delete items[k];
    fs.mkdirSync(path.dirname(stateFile), { recursive: true });
    writeAtomic(stateFile, JSON.stringify({ items }));
    return { ok: true };
  }

  /** `extra` holds events built on the fly (cloud approvals); they merge by dedupeKey like queued ones and carry the same read, done and snooze state. */
  function list(extra = []) {
    const t = now();
    const state = readState();
    const groups = new Map();
    for (const e of [...events(), ...extra.flatMap((r) => { try { return [normalize(r, now)]; } catch { return []; } })]) {
      if (e.expiresAt && Date.parse(e.expiresAt) <= t) continue;
      (groups.get(e.dedupeKey) ?? groups.set(e.dedupeKey, []).get(e.dedupeKey)).push(e);
    }
    const items = [];
    let snoozed = 0;
    for (const [dedupeKey, evs] of groups) {
      const newest = evs.reduce((a, b) => (Date.parse(b.createdAt) >= Date.parse(a.createdAt) ? b : a));
      const st = state[dedupeKey] ?? {};
      if (st.done && Date.parse(newest.createdAt) <= st.done) continue;
      if (st.snoozedUntil > t) { snoozed++; continue; }
      items.push({
        dedupeKey, source: newest.source, sourceId: newest.sourceId,
        sources: [...new Set(evs.map((e) => e.source))],
        urgency: evs.reduce((u, e) => (RANK[e.urgency] > RANK[u] ? e.urgency : u), "fyi"),
        title: newest.title, body: newest.body, link: newest.link, actions: newest.actions,
        createdAt: newest.createdAt, expiresAt: newest.expiresAt ?? null, read: !!st.read, count: evs.length,
      });
    }
    items.sort((a, b) => RANK[b.urgency] - RANK[a.urgency] || Date.parse(b.createdAt) - Date.parse(a.createdAt));
    const counts = { now: 0, today: 0, fyi: 0 };
    for (const i of items) counts[i.urgency]++;
    return { items, counts, snoozed };
  }

  function handle(req, res, url, { json, readBody, local = true, extra }) {
    if (url.pathname !== "/api/notify" && url.pathname !== "/api/notify/state") return false;
    const isState = url.pathname === "/api/notify/state";
    if (req.method === "GET" && !isState) {
      Promise.resolve().then(() => extra?.()).catch(() => []).then((e) => json(res, 200, list(e)));
      return true;
    }
    if (req.method !== "POST") { json(res, 405, { error: "Method not allowed." }); return true; }
    if (!local) { json(res, 403, { error: "Run actions on the PC that runs Canopy." }); return true; }
    readBody(req, res, (body) => {
      Promise.resolve().then(() => isState ? setState(body) : append(body))
        .then((v) => json(res, isState ? 200 : 201, v), (err) => json(res, err.status ?? 500, { error: err.message }));
    });
    return true;
  }

  return { handle, list, append };
}
