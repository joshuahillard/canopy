import fs from "node:fs";
import path from "node:path";
import { parseBoard, serializeBoard, sha1 } from "./board.mjs";

// Auto boards: one Kanban board per project (or machine, model, or one for everything), with a card per chat.
// A new chat's card lands in the column for its status. With follow "status", a card moves when its chat's status
// changes; a card Josh dragged stays put until that happens. With follow "manual", cards stay where he drags them.

export const STATUSES = ["waiting", "working", "idle", "stale", "ended"];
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
  planning: [
    { title: "Backlog", statuses: ["working", "waiting", "idle", "stale"], done: false },
    { title: "Doing", statuses: [], done: false },
    { title: "Review", statuses: [], done: false },
    { title: "Done", statuses: ["ended"], done: true },
  ],
};

export const DEFAULT_AUTO = {
  enabled: true,
  groupBy: "project",
  folder: "Canopy/Boards/Auto",
  columns: PRESETS.status,
  follow: "status",
  days: 3,
  tags: { machine: false, model: false, branch: false },
};

const safeFolder = (f) => typeof f === "string" && f.trim() && !path.isAbsolute(f) && !/^[a-zA-Z]:/.test(f) && !f.split(/[\\/]/).includes("..");

/** A full, valid config from any partial input; throws a message for a bad value. */
export function normalizeAuto(input = {}, base = DEFAULT_AUTO) {
  const out = { ...base, tags: { ...base.tags } };
  if (input == null || typeof input !== "object") throw new Error("autoBoards must be an object.");
  if ("enabled" in input) out.enabled = !!input.enabled;
  if ("groupBy" in input) { if (!GROUPS.includes(input.groupBy)) throw new Error(`groupBy must be one of ${GROUPS.join(", ")}.`); out.groupBy = input.groupBy; }
  if ("follow" in input) { if (!["status", "manual"].includes(input.follow)) throw new Error("follow must be status or manual."); out.follow = input.follow; }
  if ("days" in input) { const d = Number(input.days); if (!Number.isFinite(d) || d < 1 || d > 365) throw new Error("days must be 1 to 365."); out.days = Math.round(d); }
  if ("folder" in input) { if (!safeFolder(input.folder)) throw new Error('folder must be a relative folder without "..".'); out.folder = input.folder.replace(/\\/g, "/").replace(/^\/+|\/+$/g, ""); }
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
const folderOf = (cwd) => cwd?.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || null;

export function groupOf(s, groupBy) {
  if (groupBy === "machine") return s.host || "Unknown machine";
  if (groupBy === "model") return shortModel(s.model) || "Unknown model";
  if (groupBy === "single") return "All chats";
  return s.content_project || s.project || folderOf(s.cwd) || "No folder";
}

const fileName = (t) => t.replace(/[\\/:*?"<>|#^[\]]/g, "-").replace(/^\.+/, "").trim() || "Board";
const tagSafe = (t) => String(t).replace(/[^\p{L}\p{N}_/-]+/gu, "-").replace(/^-+|-+$/g, "");
const label = (t) => String(t).replace(/[\r\n]+/g, " ").replace(/[[\]]/g, "").trim().slice(0, 90) || "Untitled chat";

export function titleOf(s, titles) {
  return titles[s.key] || s.ask?.split("\n").find((l) => l.trim()) || s.project || s.key;
}

export function cardTextFor(s, cfg, origin, titles) {
  const tags = [];
  if (cfg.tags.machine && s.host) tags.push(`#${tagSafe(s.host)}`);
  if (cfg.tags.model && shortModel(s.model)) tags.push(`#${tagSafe(shortModel(s.model))}`);
  if (cfg.tags.branch && s.git_branch) tags.push(`#${tagSafe(s.git_branch)}`);
  return [`[${label(titleOf(s, titles))}](${origin}/?chat=${encodeURIComponent(s.key)})`, ...tags].filter((t) => t !== "#").join(" ");
}

/** The chat a card links to (an agent link does not count), or null. */
export function chatKeyOf(text) {
  for (const m of String(text).matchAll(/\]\(([^)\s]+)\)/g)) {
    try {
      const u = new URL(m[1], "http://localhost");
      const k = u.searchParams.get("chat");
      if (k && !u.searchParams.has("agent")) return k;
    } catch {}
  }
  return null;
}

let seq = 0;
const id = (p) => `${p}auto-${(++seq).toString(36)}`;

const columnFor = (cfg, status) => cfg.columns.find((c) => c.statuses.includes(status)) ?? cfg.columns[0];
const findList = (board, title) => board.lists.find((l) => l.title.trim().toLowerCase() === title.toLowerCase());

/** Builds a new board for a group. */
export function newAutoBoard(title, cfg) {
  return {
    frontmatter: `title: ${title}\naliases: [${title}]\nkanban-plugin: basic\ncanopy-auto: ${cfg.groupBy}`,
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
export function planBoard(board, sessions, cfg, mem, { origin, titles = {}, rebuild = false }) {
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
  } else {
    // A column added in Settings shows up on existing boards; removed ones stay until a rebuild, so no card is lost.
    for (const c of cfg.columns) {
      if (!lists.some((l) => l.title.trim().toLowerCase() === c.title.toLowerCase())) {
        lists.push({ id: id("l"), title: c.title, complete: c.done, cards: [], extra: [], extraAt: [] });
        changed = true;
      }
    }
  }
  const out = { ...board, lists };

  const where = new Map();
  for (const l of lists) for (const c of l.cards) { const k = chatKeyOf(c.text); if (k && !where.has(k)) where.set(k, { list: l, card: c }); }
  const archived = new Set();
  for (const line of (board.archive ?? "").split("\n")) { const k = chatKeyOf(line); if (k) archived.add(k); }

  for (const s of sessions) {
    const text = cardTextFor(s, cfg, origin, titles);
    const target = findList(out, columnFor(cfg, s.status).title) ?? lists[0];
    const hit = where.get(s.key);
    if (!hit) {
      if (archived.has(s.key) || !target) { next[s.key] = { status: s.status, text: mem[s.key]?.text ?? text }; continue; }
      target.cards.push({ id: id("c"), text, checked: target.complete });
      next[s.key] = { status: s.status, text };
      changed = true;
      continue;
    }
    const prev = mem[s.key];
    if (prev && hit.card.text === prev.text && text !== prev.text) {
      const i = hit.list.cards.indexOf(hit.card);
      hit.card = { ...hit.card, text };
      hit.list.cards[i] = hit.card;
      changed = true;
    }
    if (cfg.follow === "status" && prev && prev.status !== s.status && target && target !== hit.list) {
      hit.list.cards = hit.list.cards.filter((c) => c !== hit.card);
      const moved = { ...hit.card, checked: target.complete };
      target.cards.push(moved);
      changed = true;
    }
    next[s.key] = { status: s.status, text: prev && hit.card.text !== prev.text && hit.card.text !== text ? prev.text : text };
  }
  return { board: out, changed, mem: next };
}

/** Sessions that belong on auto boards: chats with a prompt, seen inside the window. */
export function autoSessions(state, cfg, { now = Date.now(), visible = () => true } = {}) {
  const since = now - cfg.days * 86_400_000;
  return Object.values(state.sessions ?? {}).filter((s) => visible(s.key) && (s.ask || s.iterations) && Date.parse(s.last_seen) >= since);
}

/**
 * Writes every auto board. ctx: { resolve(rel) -> abs, writeAtomic(abs, text, version) -> bool, invalidate(), memFile }.
 * Returns { boards: [{ path, title, cards, created, changed }] }.
 */
export function syncAutoBoards(state, cfg, ctx, { origin, titles = {}, rebuild = false, now, visible } = {}) {
  const sessions = autoSessions(state, cfg, { now, visible });
  let mem = {};
  try { mem = JSON.parse(fs.readFileSync(ctx.memFile, "utf8")); } catch {}
  // A chat stays on the first board it landed on for this grouping, even when its project changes mid-chat.
  const sticky = (mem.__boards ??= {})[`${cfg.groupBy}:${cfg.folder}`] ??= {};
  const groups = new Map();
  for (const s of sessions) {
    const title = cfg.groupBy === "single" ? "Canopy Work" : groupOf(s, cfg.groupBy);
    const rel = sticky[s.key] ??= `${cfg.folder}/${fileName(title)}.md`;
    if (!groups.has(rel)) groups.set(rel, { title, list: [] });
    groups.get(rel).list.push(s);
  }
  const result = [];
  let wrote = false;
  for (const [rel, { list }] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    list.sort((a, b) => a.started.localeCompare(b.started));
    const title = rel.slice(cfg.folder.length + 1, -3);
    const abs = ctx.resolve(rel);
    let board, version = null, created = false;
    if (fs.existsSync(abs)) {
      const buf = fs.readFileSync(abs);
      version = sha1(buf);
      board = parseBoard(buf.toString("utf8"));
    } else {
      board = newAutoBoard(title, cfg);
      created = true;
    }
    const step = planBoard(board, list, cfg, mem[rel] ?? {}, { origin, titles, rebuild });
    if (created || step.changed) {
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      // A board Obsidian changed in between is left alone; the next sync reads it fresh.
      if (!ctx.writeAtomic(abs, serializeBoard(step.board), version ?? undefined)) { result.push({ path: rel, title, cards: list.length, created: false, changed: false, conflict: true }); continue; }
      wrote = true;
    }
    mem[rel] = step.mem;
    result.push({ path: rel, title, cards: step.board.lists.reduce((n, l) => n + l.cards.length, 0), created, changed: created || step.changed });
  }
  try { fs.mkdirSync(path.dirname(ctx.memFile), { recursive: true }); fs.writeFileSync(ctx.memFile, JSON.stringify(mem)); } catch {}
  if (wrote) ctx.invalidate();
  return { boards: result };
}
