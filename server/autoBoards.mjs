import fs from "node:fs";
import path from "node:path";
import { engineOf } from "./claudeAdapter.mjs";
import { frontLines, parseBoard, serializeBoard, sha1 } from "./board.mjs";

// Auto boards: one Kanban board per project (or machine, model, or one for everything), with a card per chat.
// A new chat's card lands in the column for its status. With follow "status", a card moves when its chat's status
// changes; a card Josh dragged stays put until that happens. With follow "manual", cards stay where he drags them.

export const STATUSES = ["waiting", "working", "idle", "stale", "ended", "done"];
export const GROUPS = ["project", "machine", "model", "single"];

export const PRESETS = {
  status: [
    { title: "Waiting on you", statuses: ["waiting"], done: false },
    { title: "Working", statuses: ["working"], done: false },
    { title: "Idle", statuses: ["idle", "stale"], done: false },
    { title: "Done", statuses: ["ended"], done: true },
  ],
  simple: [
    { title: "Doing", statuses: ["working", "waiting"], done: false },
    { title: "Paused", statuses: ["idle", "stale"], done: false },
    { title: "Done", statuses: ["ended"], done: true },
  ],
  tasks: [
    { title: "To do", statuses: ["idle", "stale"], done: false },
    { title: "Doing", statuses: ["working"], done: false },
    { title: "Waiting on you", statuses: ["waiting"], done: false },
    { title: "Done", statuses: ["ended", "done"], done: true },
  ],
  planning: [
    { title: "Backlog", statuses: ["working", "waiting", "idle", "stale"], done: false },
    { title: "Doing", statuses: [], done: false },
    { title: "Review", statuses: [], done: false },
    { title: "Done", statuses: ["ended"], done: true },
  ],
};

export const DEFAULT_AUTO = {
  enabled: false,
  groupBy: "project",
  folder: "Canopy/Boards/Auto",
  columns: PRESETS.tasks,
  follow: "status",
  days: 3,
  tags: { machine: false, model: false, branch: false },
  hideTrivial: true,
  hideScheduled: false,
  skipProjects: [],
};

export const safeFolder = (f) => typeof f === "string" && f.trim() && !path.isAbsolute(f) && !/^[a-zA-Z]:/.test(f) && !f.split(/[\\/]/).includes("..");

/** A full, valid config from any partial input; throws a message for a bad value. */
export function normalizeAuto(input = {}, base = DEFAULT_AUTO) {
  const out = { ...base, tags: { ...base.tags }, skipProjects: [...(base.skipProjects ?? [])] };
  if (input == null || typeof input !== "object") throw new Error("autoBoards must be an object.");
  if ("enabled" in input) out.enabled = !!input.enabled;
  if ("groupBy" in input) { if (!GROUPS.includes(input.groupBy)) throw new Error(`groupBy must be one of ${GROUPS.join(", ")}.`); out.groupBy = input.groupBy; }
  if ("follow" in input) { if (!["status", "manual"].includes(input.follow)) throw new Error("follow must be status or manual."); out.follow = input.follow; }
  if ("days" in input) { const d = Number(input.days); if (!Number.isFinite(d) || d < 1 || d > 365) throw new Error("days must be 1 to 365."); out.days = Math.round(d); }
  if ("folder" in input) { if (!safeFolder(input.folder)) throw new Error('folder must be a relative folder without "..".'); out.folder = input.folder.replace(/\\/g, "/").replace(/^\/+|\/+$/g, ""); }
  if ("hideTrivial" in input) out.hideTrivial = !!input.hideTrivial;
  if ("hideScheduled" in input) out.hideScheduled = !!input.hideScheduled;
  if ("skipProjects" in input) {
    const a = input.skipProjects;
    if (!Array.isArray(a) || a.length > 100 || a.some((x) => typeof x !== "string")) throw new Error("skipProjects must be a list of up to 100 names.");
    out.skipProjects = [...new Set(a.map((x) => x.trim()).filter(Boolean))];
  }
  if ("tags" in input && input.tags && typeof input.tags === "object") for (const k of Object.keys(out.tags)) if (k in input.tags) out.tags[k] = !!input.tags[k];
  if ("columns" in input) {
    if (!Array.isArray(input.columns) || !input.columns.length || input.columns.length > 12) throw new Error("columns must list 1 to 12 columns.");
    const seen = new Set();
    out.columns = input.columns.map((c) => {
      const title = String(c?.title ?? "").replace(/[\r\n]+/g, " ").trim();
      if (!title || title.startsWith("#")) throw new Error("Every column needs a name.");
      if (seen.has(title.toLowerCase())) throw new Error(`Two columns are named ${title}.`);
      seen.add(title.toLowerCase());
      return { title, statuses: STATUSES.filter((s) => Array.isArray(c.statuses) && c.statuses.includes(s)), done: !!c.done };
    });
  }
  return out;
}

const shortModel = (m) => (m ? m.replace(/^claude-/, "").replace(/-\d{8}$/, "").replace(/\[.*\]$/, "") : null);
export const UNSORTED = "Unsorted";

/** The group a chat belongs to, or null when it was dropped. Project grouping uses only the topic project, never the folder. */
export function groupOf(s, groupBy) {
  if (groupBy === "machine") return s.host || "Unknown machine";
  if (groupBy === "model") return shortModel(s.model) || "Unknown model";
  if (groupBy === "single") return "All chats";
  if (s.topic_drop) return null;
  return String(s.content_project ?? "").trim() || UNSORTED;
}

const fileName = (t) => t.replace(/[\\/:*?"<>|#^[\]]/g, "-").replace(/^\.+/, "").trim() || "Board";
const tagSafe = (t) => String(t).replace(/[^\p{L}\p{N}_/-]+/gu, "-").replace(/^-+|-+$/g, "");
const label = (t) => String(t).replace(/[\r\n]+/g, " ").replace(/[[\]]/g, "").trim().slice(0, 90) || "Untitled chat";

const PLACEHOLDER = "Untitled chat";
const cleanTitle = (t) => String(t ?? "").replace(/^\s*title:\s*/i, "").replace(/\s+/g, " ").trim();

/** A chat's card title: its title without a "Title:" lead; the first ask line when the title is empty or just the project name. */
function titleOf(s, titles) {
  const project = String(s.content_project ?? "").trim().toLowerCase();
  const usable = (t) => t && t.toLowerCase() !== project;
  const named = cleanTitle(titles[s.key]);
  if (usable(named)) return named;
  const ask = cleanTitle(s.ask?.split("\n").find((l) => l.trim()));
  return usable(ask) ? ask : PLACEHOLDER;
}

const BRANCH_SKIP = new Set(["main", "master", "head", ""]);
const branchOf = (s) => { const b = String(s.git_branch ?? "").trim(); return BRANCH_SKIP.has(b.toLowerCase()) ? null : b; };
const STOP = new Set("a an and the of to in on for with is it at by from as or be this that my add fix make new use update test".split(" "));
const SAME = { push: "publish", ship: "publish", deploy: "publish", published: "publish", release: "release", releases: "release" };
const tokens = (t, project = "") => {
  const skip = new Set(String(project).toLowerCase().match(/[a-z0-9]+/g) ?? []);
  const words = (String(t).toLowerCase().match(/[a-z0-9][a-z0-9.]*/g) ?? []).map((w) => w.replace(/\.+$/, ""));
  return new Set(words.filter((w) => w && !STOP.has(w) && !skip.has(w) && !/^[\d.]+$/.test(w)).map((w) => SAME[w] ?? w));
};
const jaccard = (a, b) => {
  if (!a.size || !b.size) return 0;
  let n = 0;
  for (const x of a) if (b.has(x)) n++;
  return n / (a.size + b.size - n);
};
const URGENCY = { waiting: 0, working: 1, idle: 2, stale: 3, ended: 4, done: 4 };
const statusOf = (list) => list.map((s) => s.status).sort((a, b) => (URGENCY[a] ?? 5) - (URGENCY[b] ?? 5))[0];

/** Groups one board's chats into feature clusters: same branch, else same topic_feature, else similar titles. */
function clusterChats(list, titles) {
  const parent = list.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const join = (i, j) => { parent[find(i)] = find(j); };
  const byName = new Map(), loose = [];
  list.forEach((s, i) => {
    const br = branchOf(s)?.toLowerCase(), ft = s.topic_feature ? String(s.topic_feature).trim().toLowerCase() : "";
    for (const n of new Set([br, ft].filter(Boolean))) { if (byName.has(n)) join(i, byName.get(n)); else byName.set(n, i); }
    const t = titleOf(s, titles);
    if (!br && !ft && t !== PLACEHOLDER) loose.push([i, tokens(t, s.content_project)]);
  });
  const shared = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n; };
  for (let x = 0; x < loose.length; x++) for (let y = 0; y < x; y++) if (jaccard(loose[x][1], loose[y][1]) >= 0.5 && shared(loose[x][1], loose[y][1]) >= 2) join(loose[x][0], loose[y][0]);
  const groups = new Map();
  list.forEach((s, i) => { const r = find(i); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(s); });
  return [...groups.values()].map((chats) => {
    chats.sort((a, b) => String(a.started ?? "").localeCompare(String(b.started ?? "")));
    const keys = chats.map((c) => c.key).sort();
    return { id: keys[0], keys, chats, status: statusOf(chats) };
  });
}

function cardTextFor(cluster, cfg, origin, titles) {
  const chats = cluster.chats;
  const first = chats[0];
  const title = label(chats.find((c) => c.topic_feature)?.topic_feature ?? chats.find((c) => branchOf(c))?.git_branch ?? titleOf(first, titles)).replace(/#/g, "");
  const tags = [];
  const add = (t) => { if (t && t !== "#" && !tags.includes(t)) tags.push(t); };
  for (const s of chats) {
    if (cfg.tags.machine && s.host) add(`#${tagSafe(s.host)}`);
    if (cfg.tags.model && shortModel(s.model)) add(`#${tagSafe(shortModel(s.model))}`);
    if (cfg.tags.branch && s.git_branch) add(`#${tagSafe(s.git_branch)}`);
  }
  const head = [title, ...tags].join(" ");
  return [head, ...chats.map((s) => `[${label(titleOf(s, titles))}](${origin}/?chat=${encodeURIComponent(s.key)})`)].join("\n");
}

/** Every chat a card links to (agent links do not count). */
export function chatKeysOf(text) {
  const keys = [];
  for (const m of String(text).matchAll(/\]\(([^)\s]+)\)/g)) {
    try {
      const u = new URL(m[1], "http://localhost");
      const k = u.searchParams.get("chat");
      if (k && !u.searchParams.has("agent") && !keys.includes(k)) keys.push(k);
    } catch {}
  }
  return keys;
}

/** The first chat a card links to, or null. */
export const chatKeyOf = (text) => chatKeysOf(text)[0] ?? null;

let seq = 0;
const id = (p) => `${p}auto-${(++seq).toString(36)}`;

const columnFor = (cfg, status) => cfg.columns.find((c) => c.statuses.includes(status)) ?? cfg.columns[0];
const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
const findList = (board, title) => board.lists.find((l) => l.title.trim().toLowerCase() === title.toLowerCase());

const AUTO_VERSION = 2;
const STAMP = `canopy-auto-v: ${AUTO_VERSION}`;

/** Builds a new board for a group. */
export function newAutoBoard(title, cfg) {
  return {
    frontmatter: `title: ${JSON.stringify(title)}\naliases: [${JSON.stringify(title)}]\nkanban-plugin: basic\ncanopy-auto: ${cfg.groupBy}\n${STAMP}`,
    preamble: [],
    lists: cfg.columns.map((c) => ({ id: id("l"), title: c.title, complete: c.done, cards: [], extra: [], extraAt: [] })),
    archive: null,
    settings: JSON.stringify({ "kanban-plugin": "basic", "list-collapse": cfg.columns.map(() => false), "new-card-insertion-method": "append" }),
    eol: "\n",
    bom: false,
  };
}

/**
 * Pure step for one board: adds missing chat cards, moves cards whose chat status changed (follow "status"),
 * refreshes titles the user has not edited, and with `rebuild` makes the columns match the config.
 * mem: { [chatKey]: { status, text } } for this board; returns the next mem.
 */
export function planBoard(board, sessions, cfg, mem, { origin, titles = {}, rebuild = false, all = null, addColumns = true }) {
  let changed = false;
  const next = { ...mem };
  let lists = board.lists.map((l) => ({ ...l, cards: [...l.cards] }));

  if (rebuild) {
    const keep = cfg.columns.map((c) => {
      const old = lists.find((l) => l.title.trim().toLowerCase() === c.title.toLowerCase());
      return old ? { ...old, title: c.title, complete: c.done } : { id: id("l"), title: c.title, complete: c.done, cards: [], extra: [], extraAt: [] };
    });
    const byKey = Object.fromEntries(sessions.map((s) => [s.key, s]));
    for (const l of lists) {
      if (keep.some((k) => k.id === l.id)) continue;
      for (const card of l.cards) {
        const s = byKey[chatKeyOf(card.text)];
        const to = s ? keep.find((k) => k.title === columnFor(cfg, s.status).title) : keep[0];
        to.cards.push({ ...card, checked: to.complete });
      }
      if (l.extra?.length) { keep[0].extra = [...(keep[0].extra ?? []), ...l.extra]; keep[0].extraAt = [...(keep[0].extraAt ?? []), ...l.extra.map(() => null)]; }
    }
    const before = JSON.stringify(lists.map((l) => [l.title, l.complete, l.cards.map((c) => c.id)]));
    lists = keep;
    if (JSON.stringify(lists.map((l) => [l.title, l.complete, l.cards.map((c) => c.id)])) !== before) changed = true;
  } else if (addColumns) {
    // A column added in Settings shows up on existing boards; removed ones stay until a rebuild, so no card is lost.
    // Only a change to the column settings adds them, so a column Josh renamed or deleted on the board stays that way.
    for (const c of cfg.columns) {
      if (!lists.some((l) => l.title.trim().toLowerCase() === c.title.toLowerCase())) {
        lists.push({ id: id("l"), title: c.title, complete: c.done, cards: [], extra: [], extraAt: [] });
        changed = true;
      }
    }
  }
  const out = { ...board, lists };

  const where = new Map();
  const mapCards = () => {
    where.clear();
    for (const l of lists) for (const c of l.cards) for (const k of chatKeysOf(c.text)) if (!where.has(k)) where.set(k, { list: l, card: c });
  };
  mapCards();
  // A chat that now belongs to another board (in `all`, not in this board's sessions) leaves its card here,
  // but only while the card still holds what the server wrote. A card left with no chat is deleted.
  if (all) {
    const here = new Set(sessions.map((s) => s.key));
    for (const l of lists) for (const card of [...l.cards]) {
      const moved = chatKeysOf(card.text).filter((k) => !here.has(k) && all.has(k));
      const entry = moved.length && Object.keys(next).find((k) => next[k].text === card.text);
      if (!entry) continue;
      const lines = card.text.split("\n").filter((ln) => !chatKeysOf(ln).some((k) => moved.includes(k)));
      const i = l.cards.indexOf(card);
      if (!lines.slice(1).some((ln) => chatKeysOf(ln).length)) { l.cards.splice(i, 1); delete next[entry]; }
      else { const text = lines.join("\n"); l.cards[i] = { ...card, text }; next[entry] = { ...next[entry], text }; }
      for (const k of moved) where.delete(k);
      for (const k of chatKeysOf(card.text)) if (where.get(k)?.card === card) where.set(k, { list: l, card: l.cards[i] });
      changed = true;
    }
  }
  const archived = new Set();
  for (const line of (board.archive ?? "").split("\n")) for (const k of chatKeysOf(line)) archived.add(k);
  // A chat the server placed earlier whose card is now gone (deleted, not archived) stays off the board.
  const deleted = new Set();
  for (const e of Object.values(next)) if (typeof e?.text === "string" && e.list !== null) for (const k of chatKeysOf(e.text)) if (!where.has(k)) deleted.add(k);

  // Cards are features: chats on one branch or topic share a card, so memory is kept per card (its sorted first chat key).
  const live = sessions.filter((s) => where.has(s.key) || !(archived.has(s.key) || deleted.has(s.key)));
  for (const cluster of clusterChats(live, titles)) {
    mapCards();
    const { id: cid, keys, status } = cluster;
    const text = cardTextFor(cluster, cfg, origin, titles);
    const pos = (e) => lists.indexOf(e.list) * 1e4 + e.list.cards.indexOf(e.card);
    const hits = [...new Set(keys.map((k) => where.get(k)).filter(Boolean))].sort((x, y) => pos(x) - pos(y));
    const hit = hits[0];
    const target = findList(out, columnFor(cfg, status).title) ?? lists[0];
    if (!hit) {
      if (!target) { next[cid] = { status, text, list: null }; continue; }
      target.cards.push({ id: id("c"), text, checked: target.complete });
      next[cid] = { status, text, list: target.title };
      changed = true;
      continue;
    }
    const ents = Object.entries(next).filter(([k, v]) => typeof v?.text === "string" && (k === cid || chatKeysOf(v.text).some((x) => keys.includes(x))));
    const prev = (ents.find(([, v]) => v.text === hit.card.text) ?? ents.find(([k]) => k === cid) ?? ents[0])?.[1];
    // One card per cluster: cards the server wrote for the same chats go, and their stale memory with them.
    for (const [k, e] of ents) {
      if (e.text !== hit.card.text) for (const l of lists) {
        const dup = l.cards.find((c) => c !== hit.card && c.text === e.text);
        if (dup) { l.cards = l.cards.filter((c) => c !== dup); changed = true; }
      }
      if (k !== cid) delete next[k];
    }
    if (prev && hit.card.text !== prev.text) {
      const have = chatKeysOf(hit.card.text);
      const add = text.split("\n").slice(1).filter((ln) => chatKeysOf(ln).some((k) => !have.includes(k)));
      if (add.length) { const i = hit.list.cards.indexOf(hit.card); hit.card = { ...hit.card, text: [hit.card.text, ...add].join("\n") }; hit.list.cards[i] = hit.card; changed = true; }
    }
    if (prev && hit.card.text === prev.text && text !== prev.text) {
      const i = hit.list.cards.indexOf(hit.card);
      hit.card = { ...hit.card, text };
      hit.list.cards[i] = hit.card;
      changed = true;
    }
    // A card the server last placed in a column follows its chat; one Josh dragged waits for the next status change.
    let list = prev?.list ?? hit.list.title;
    if (cfg.follow === "status" && target) {
      if (target !== hit.list && (!prev?.list || same(prev.list, hit.list.title) || prev.status !== status)) {
        hit.list.cards = hit.list.cards.filter((c) => c !== hit.card);
        target.cards.push({ ...hit.card, checked: target.complete });
        changed = true;
      }
      if (hit.list === target || !hit.list.cards.includes(hit.card)) list = target.title;
    }
    next[cid] = { status, text: prev && hit.card.text !== prev.text && hit.card.text !== text ? prev.text : text, list };
  }
  // A card the server wrote whose chats all aged out or vanished goes to the first done column, once.
  const done = cfg.columns.filter((c) => c.done).map((c) => findList(out, c.title)).find(Boolean);
  const present = all ?? new Set(sessions.map((s) => s.key));
  if (done && cfg.follow === "status") {
    for (const l of lists) {
      if (l === done || cfg.columns.some((c) => c.done && same(c.title, l.title))) continue;
      for (const card of [...l.cards]) {
        const ck = chatKeysOf(card.text);
        const entry = ck.length && !ck.some((k) => present.has(k)) && Object.keys(next).find((k) => next[k].text === card.text);
        if (!entry) continue;
        l.cards = l.cards.filter((c) => c !== card);
        done.cards.push({ ...card, checked: done.complete });
        next[entry] = { ...next[entry], list: done.title };
        changed = true;
      }
    }
  }
  return { board: out, changed, mem: next };
}

/** Sessions that belong on auto boards: chats seen inside the window, minus trivial and scheduled ones when configured. */
function autoSessions(state, cfg, { now = Date.now(), visible = () => true, titles = {} } = {}) {
  const since = now - cfg.days * 86_400_000;
  return Object.values(state.sessions ?? {}).filter((s) => {
    if (!visible(s.key) || !(Date.parse(s.last_seen) >= since)) return false;
    if (cfg.hideTrivial ? !(s.ask && s.iterations >= 1) : !(s.ask || s.iterations)) return false;
    if (cfg.hideScheduled && /^scheduled\b/i.test(titleOf(s, titles))) return false;
    return true;
  });
}

export const RUN_KEEP = 3;
const RUN_STATUS = { pending: "idle", running: "working", waiting: "waiting", done: "ended", cancelled: "ended", failed: "stale" };
const p2 = (n) => String(n).padStart(2, "0");

/**
 * Chat-shaped sessions for automation runs, so each run is a card on its project's board. Runs run in temp
 * folders and the chat pipeline drops those, so they come in here instead. A done run lands in Done; a failed
 * one stays in an open column marked "(failed)"; a waiting one in the waiting column. Only the newest `keep` runs
 * per automation stay; older cards retire to Done like any card whose chat aged out.
 * runs: newest first, { id, automationId, status, startedAt, endedAt, sessionId }. sessionOf(id) -> chat view or null.
 * projectOf(automation) -> project name. Returns { [key]: session } to merge into the state's sessions.
 */
export function runSessions(runs, automations, sessionOf, projectOf, { keep = RUN_KEEP, now = Date.now() } = {}) {
  const names = new Map(automations.map((a) => [a.id, a]));
  const seen = new Map();
  const out = {};
  for (const r of runs) {
    const a = names.get(r.automationId);
    const n = seen.get(r.automationId) ?? 0;
    if (!a || !r.sessionId || n >= keep) continue;
    seen.set(r.automationId, n + 1);
    const v = sessionOf(r.sessionId) ?? {};
    const key = engineOf(v.model) === "claude" && v.claudeSessionId ? `${v.host}:${v.claudeSessionId}` : `live:${r.sessionId}`;
    const d = new Date(r.startedAt);
    const mark = r.status === "failed" ? " (failed)" : r.status === "waiting" ? " (waiting)" : "";
    const title = `${a.name} ${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}${mark}`;
    out[key] = { key, host: v.host ?? "", model: v.model ?? null, status: RUN_STATUS[r.status] ?? "idle", ask: title, iterations: 1, content_project: projectOf(a) || UNSORTED, topic_feature: title, started: r.startedAt, last_seen: r.endedAt ?? new Date(now).toISOString() };
  }
  return out;
}

const ARCHIVE = "Archive";
// Only the front matter marks an auto board; a canopy-auto line in a note's body or code block does not.
const autoFront = (abs) => frontLines(fs.readFileSync(abs, "utf8"));
const isAuto = (fm) => fm.some((l) => /^canopy-auto\s*:/.test(l));
/** True when the file exists and is not an auto board, so a sync must not write it. */
function userNote(abs) {
  try { return !isAuto(autoFront(abs)); } catch { return false; }
}

/** Moves one board file into <folder>/Archive/ under a free name; returns its new rel path, or null when it cannot move. */
function moveToArchive(folder, abs, ctx) {
  const base = path.basename(abs, ".md");
  let target;
  try {
    for (let n = 1; ; n++) {
      target = ctx.resolve(`${folder}/${ARCHIVE}/${n > 1 ? `${base} ${n}` : base}.md`);
      if (!fs.existsSync(target)) break;
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.renameSync(abs, target);
  } catch { return null; }
  return `${folder}/${ARCHIVE}/${path.basename(target)}`;
}

/** Moves auto boards that lack the current version stamp into Archive/, decided per board. Nothing is deleted.
 *  Boards that memory from this model already tracks (written before the stamp existed) are kept and stamped on the next write. */
function archiveOld(cfg, ctx, mem) {
  const current = mem.__version === AUTO_VERSION;
  const moved = [];
  const dir = path.dirname(ctx.resolve(`${cfg.folder}/_.md`));
  let names = [];
  try { names = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".md")).map((e) => e.name); } catch { return moved; }
  for (const name of names) {
    const rel = `${cfg.folder}/${name}`;
    if (current && mem[rel]) continue;
    const abs = path.join(dir, name);
    let head;
    try { head = autoFront(abs); } catch { continue; }
    if (!isAuto(head) || head.some((l) => l.trim() === STAMP)) continue;
    const to = moveToArchive(cfg.folder, abs, ctx);
    if (!to) continue;
    moved.push(to);
    delete mem[rel];
    for (const sticky of Object.values(mem.__boards ?? {})) for (const k of Object.keys(sticky)) if (sticky[k] === rel) delete sticky[k];
  }
  return moved;
}

/**
 * Writes every auto board. ctx: { resolve(rel) -> abs, writeAtomic(abs, text, version) -> bool, invalidate(), memFile }.
 * With dry, only the project names come back and nothing is written or moved. Returns { boards: [{ path, title, cards, created, changed }], archived: [paths moved], projects: [names seen] }.
 */
export function syncAutoBoards(state, cfg, ctx, { origin, titles = {}, rebuild = false, now, visible, dry = false } = {}) {
  const sessions = autoSessions(state, cfg, { now, visible, titles });
  let mem = {};
  try { mem = JSON.parse(fs.readFileSync(ctx.memFile, "utf8")); } catch {}
  if (!mem || typeof mem !== "object" || Array.isArray(mem)) mem = {};
  // Memory belongs to the vault it was written for; a different vault starts clean.
  if (ctx.root && mem.__root && mem.__root !== ctx.root) mem = {};
  if (ctx.root) mem.__root = ctx.root;
  // Project boards follow a chat's current project. Other groupings keep a chat on the first board it landed on.
  // Boards are rebuilt, not merged: auto boards without the version stamp are archived once, whatever memory holds.
  const archived = dry ? [] : archiveOld(cfg, ctx, mem);
  const setKey = `${cfg.groupBy}:${cfg.folder}`;
  // Changing grouping or folder replaces the previous auto set instead of adding a second one.
  if (!dry && mem.__set && mem.__set.key !== setKey) {
    for (const rel of mem.__set.files ?? []) {
      try {
        const abs = ctx.resolve(rel);
        if (isAuto(autoFront(abs))) {
          const to = moveToArchive(mem.__set.key.slice(mem.__set.key.indexOf(":") + 1), abs, ctx);
          if (to) archived.push(to);
        }
      } catch {}
      delete mem[rel];
    }
    delete mem.__boards?.[mem.__set.key];
    delete mem.__set;
    ctx.invalidate();
  }
  if (rebuild && !dry) for (const rel of Object.keys(mem)) if (rel.endsWith(".md") && !fs.existsSync(ctx.resolve(rel))) delete mem[rel];
  const sticky = (mem.__boards ??= {})[setKey] ??= {};
  // "Agent Rules" and "agent-rules" are one board: the first spelling seen keeps the file. Symbols count, so C++ and C# are two boards.
  const norm = (n) => n.toLowerCase().replace(/[\s_-]+/g, "");
  // A board that had to take a free name ("canopy 2") is found again through the names memory.
  const named = Object.entries(mem.__names ?? {}).filter(([, rel]) => mem[rel] && rel.startsWith(`${cfg.folder}/`));
  const byNorm = new Map(named);
  const owned = new Set(named.map(([, rel]) => rel));
  for (const rel of Object.keys(mem)) if (!owned.has(rel) && rel.startsWith(`${cfg.folder}/`) && rel.endsWith(".md") && !rel.slice(cfg.folder.length + 1).includes("/")) byNorm.set(norm(rel.slice(cfg.folder.length + 1, -3)), rel);
  const taken = new Set([...byNorm.values()].map((r) => r.toLowerCase()));
  // A new board never takes a file name another board or a note of Josh's already holds.
  const free = (rel) => !taken.has(rel.toLowerCase()) && (dry || !userNote(ctx.resolve(rel)));
  const relFor = (name) => {
    const n = norm(name);
    if (!byNorm.has(n)) {
      const base = `${cfg.folder}/${fileName(name)}`;
      let rel = `${base}.md`;
      for (let i = 2; !free(rel); i++) rel = `${base} ${i}.md`;
      byNorm.set(n, rel);
      taken.add(rel.toLowerCase());
    }
    return byNorm.get(n);
  };
  const skip = new Set(cfg.skipProjects.map((p) => p.toLowerCase()));
  const projects = new Set();
  const groups = new Map();
  for (const s of sessions) {
    const name = cfg.groupBy === "single" ? "Canopy Work" : groupOf(s, cfg.groupBy);
    if (!name) continue;
    projects.add(name);
    if (cfg.groupBy === "project" && skip.has(name.toLowerCase())) continue;
    const rel = cfg.groupBy === "project" ? relFor(name) : (sticky[s.key] ??= relFor(name));
    if (!groups.has(rel)) groups.set(rel, { title: name, list: [] });
    groups.get(rel).list.push(s);
  }
  const all = new Set([...groups.values()].flatMap((g) => g.list.map((s) => s.key)));
  if (dry) return { boards: [], archived: [], projects: [...projects].sort() };
  // A project board with no current chats is still visited, so chats that moved to another project leave it.
  if (cfg.groupBy === "project") {
    for (const rel of Object.keys(mem)) {
      if (rel.startsWith(`${cfg.folder}/`) && !rel.startsWith(`${cfg.folder}/Archive/`) && !groups.has(rel) && fs.existsSync(ctx.resolve(rel))) groups.set(rel, { title: rel.slice(cfg.folder.length + 1, -3), list: [] });
    }
  }
  // Configured columns are added to a board only when the column settings changed since that board was last written.
  const columns = JSON.stringify(cfg.columns.map((c) => c.title));
  const seenColumns = mem.__columns && typeof mem.__columns === "object" ? mem.__columns : {};
  const result = [];
  let wrote = false;
  for (const [rel, { list }] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    list.sort((a, b) => String(a.started ?? "").localeCompare(String(b.started ?? "")));
    const title = rel.slice(cfg.folder.length + 1, -3);
    const abs = ctx.resolve(rel);
    if (!fs.existsSync(abs) && mem[rel]) continue; // deleted on purpose; a rebuild brings it back
    let board, version = null, created = false;
    if (userNote(abs)) continue;
    if (fs.existsSync(abs)) {
      const buf = fs.readFileSync(abs);
      version = sha1(buf);
      board = parseBoard(buf.toString("utf8"));
    } else {
      board = newAutoBoard(title, cfg);
      created = true;
    }
    const stamp = !created && !board.frontmatter.split(/\r?\n/).some((l) => l.trim() === STAMP);
    if (stamp) board.frontmatter += `\n${STAMP}`;
    const step = planBoard(board, list, cfg, mem[rel] ?? {}, { origin, titles, rebuild, all, addColumns: seenColumns[rel] !== columns });
    if (created || stamp || step.changed) {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      // A board Obsidian changed in between is left alone; the next sync reads it fresh.
      if (!ctx.writeAtomic(abs, serializeBoard(step.board), version ?? undefined)) { result.push({ path: rel, title, cards: list.length, created: false, changed: false, conflict: true }); continue; }
      wrote = true;
    }
    mem[rel] = step.mem;
    seenColumns[rel] = columns;
    result.push({ path: rel, title, cards: step.board.lists.reduce((n, l) => n + l.cards.length, 0), created, changed: created || step.changed });
  }
  if (archived.length) wrote = true;
  mem.__version = AUTO_VERSION;
  mem.__columns = Object.fromEntries(Object.entries(seenColumns).filter(([rel]) => mem[rel]));
  mem.__names = Object.fromEntries([...byNorm].filter(([, rel]) => mem[rel]));
  mem.__set = { key: setKey, files: Object.keys(mem).filter((k) => k.startsWith(`${cfg.folder}/`) && k.endsWith(".md") && !k.startsWith(`${cfg.folder}/${ARCHIVE}/`)) };
  try { fs.mkdirSync(path.dirname(ctx.memFile), { recursive: true }); ctx.writeAtomic(ctx.memFile, JSON.stringify(mem)); } catch (err) { console.error("auto boards: memory not saved:", err.message); }
  if (wrote) ctx.invalidate();
  return { boards: result, archived, projects: [...projects].sort() };
}
