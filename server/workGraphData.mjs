// Work graph data: notes with a node_kind become nodes, [[links]] become edges, receipts become heat and flow.
// Read only. Never returns note bodies or receipt intent/outcome text.
import fs from "node:fs";
import path from "node:path";
import { readJson } from "./jsonFile.mjs";

const SKIP = ["Data Lake/00-raw", "90 Archive", ".obsidian", "_System/run-state"];
const TICKET = /\b[A-Z]{2,8}-\d+\b/;
const DAY_MS = 86_400_000;
export const stats = { noteReads: 0, receiptReads: 0 };

const vaultCache = new Map(); // root -> { sig, scan }
const dayCache = new Map(); // `${dir}\0${day}` -> { mtime, list }

const pad = (n) => String(n).padStart(2, "0");
export const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const addDays = (ms, n) => { const d = new Date(ms); d.setDate(d.getDate() + n); return d.getTime(); };
const unq = (s) => s.trim().replace(/^(['"])(.*)\1$/, "$2");

function splitList(s) {
  const out = [];
  let cur = "";
  let q = null;
  for (const ch of s) {
    if (q) { cur += ch; if (ch === q) q = null; } else if (ch === "'" || ch === '"') { q = ch; cur += ch; } else if (ch === ",") { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out.map(unq).filter(Boolean);
}

/** Top-level keys of the leading frontmatter block, or null. Values are strings or string lists. */
export function parseFrontmatter(text) {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return null;
  const end = lines.findIndex((l, i) => i > 0 && l.trim() === "---");
  if (end < 0) return null;
  const fm = {};
  let key = null;
  for (const line of lines.slice(1, end)) {
    const item = /^\s+-\s+(.*)$/.exec(line) ?? /^-\s+(.*)$/.exec(line);
    if (item && key) { if (!Array.isArray(fm[key])) fm[key] = []; fm[key].push(unq(item[1])); continue; }
    const m = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!m) continue;
    key = m[1];
    const v = m[2].trim();
    fm[key] = v.startsWith("[") && v.endsWith("]") && !v.startsWith("[[") ? splitList(v.slice(1, -1)) : unq(v);
  }
  return fm;
}

/** Link targets only: the part of [[target|alias#heading]] before | and #. */
export function extractLinks(text) {
  const out = [];
  for (const m of text.matchAll(/\[\[([^\]\n]+?)\]\]/g)) {
    const t = m[1].split("|")[0].split("#")[0].trim().replace(/\.md$/i, "");
    if (t) out.push(t);
  }
  return out;
}

const asList = (v) => (Array.isArray(v) ? v : v ? [v] : []);

function walk(root) {
  const files = [];
  const rec = (rel) => {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (e.name.startsWith(".") || e.name === "node_modules" || SKIP.some((s) => r === s || r.startsWith(`${s}/`))) continue;
        rec(r);
      } else if (e.isFile() && e.name.endsWith(".md")) files.push(r);
    }
  };
  rec("");
  return files;
}

/** { notes: [{ path, kind, title }], links: [[a, b]], kinds, index: Map(path -> idx) }, cached by file count and max mtime. */
export function scanVault(root) {
  const files = walk(root);
  let max = 0;
  const mt = new Map();
  for (const f of files) { const m = fs.statSync(path.join(root, f)).mtimeMs; mt.set(f, m); if (m > max) max = m; }
  const sig = `${files.length}:${max}`;
  const hit = vaultCache.get(root);
  if (hit?.sig === sig) return hit.scan;

  const notes = [];
  const raw = [];
  for (const f of files) {
    stats.noteReads++;
    const text = fs.readFileSync(path.join(root, f), "utf8");
    const fm = parseFrontmatter(text);
    if (!fm?.node_kind) continue;
    const extra = ["project", "customer"].flatMap((k) => asList(fm[k]).map((v) => (v.includes("[[") ? null : v))).filter(Boolean);
    notes.push({ path: f, kind: String(fm.node_kind), title: fm.title || path.basename(f, ".md"), aliases: asList(fm.aliases) });
    raw.push([...extractLinks(text), ...extra]);
  }
  const bySuffix = new Map();
  const byAlias = new Map();
  notes.forEach((n, i) => {
    const segs = n.path.replace(/\.md$/, "").split("/");
    for (let s = segs.length - 1; s >= 0; s--) { const k = segs.slice(s).join("/").toLowerCase(); if (!bySuffix.has(k)) bySuffix.set(k, i); }
    for (const a of n.aliases) { const k = a.toLowerCase(); if (!byAlias.has(k)) byAlias.set(k, i); }
  });
  const seen = new Set();
  const links = [];
  raw.forEach((targets, a) => {
    for (const t of targets) {
      const k = t.toLowerCase();
      const b = bySuffix.get(k) ?? byAlias.get(k);
      if (b == null || b === a) continue;
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      if (seen.has(key)) continue;
      seen.add(key);
      links.push([a, b]);
    }
  });
  const kinds = [...new Set(notes.map((n) => n.kind))].sort();
  const scan = { notes, links, kinds, index: new Map(notes.map((n, i) => [n.path, i])) };
  vaultCache.set(root, { sig, scan });
  return scan;
}

const sha7 = (c) => {
  const s = typeof c === "string" ? c : c && typeof c === "object" ? (c.sha ?? c.commit ?? c.hash ?? c.id ?? JSON.stringify(c)) : "";
  return /\b[0-9a-f]{7,40}\b/i.exec(String(s))?.[0].slice(0, 7).toLowerCase() ?? null;
};

function normalize(j, id) {
  const ev = j.evidence ?? {};
  const at = Date.parse(j.recorded_at);
  if (!Number.isFinite(at)) return null;
  const root = j.git_snapshots?.[0]?.root ?? j.cwd ?? "";
  const tools = asList(ev.connected_tools).map(String);
  const cmds = asList(ev.shell_commands).map(String).join("\n");
  return {
    id, at, day: dayOf(at),
    source: String(j.capture_source ?? ""),
    session: String(j.session_id ?? ""),
    repo: /^[/\\]|^[A-Za-z]:/.test(root) ? path.basename(root.replace(/\\/g, "/")) : "",
    files: asList(ev.files_touched).map(String),
    commits: [...new Set(asList(ev.commit_refs_observed).map(sha7).filter(Boolean))],
    tools,
    ticket: TICKET.test(String(j.intent ?? "")) || TICKET.test(cmds) || tools.some((t) => /linear|clickup/i.test(t)),
  };
}

/** Normalized receipts on or after sinceDay (YYYY-MM-DD, local). Past day folders are cached for good; today's by mtime. */
export function readReceipts(dir, { sinceDay = "0000-00-00", now = Date.now() } = {}) {
  let names;
  try { names = fs.readdirSync(dir); } catch { return []; }
  const today = dayOf(now);
  const floor = dayOf(addDays(Date.parse(`${sinceDay}T12:00:00`) || 0, -1));
  const out = [];
  for (const day of names) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < floor) continue;
    const folder = path.join(dir, day);
    const key = `${dir}\0${day}`;
    const live = day >= today;
    const mtime = live ? fs.statSync(folder).mtimeMs : 0;
    let hit = dayCache.get(key);
    if (!hit || hit.mtime !== mtime) {
      const list = [];
      for (const f of fs.readdirSync(folder)) {
        if (!f.endsWith(".json")) continue;
        stats.receiptReads++;
        const j = readJson(path.join(folder, f), null);
        const r = j && normalize(j, f.slice(0, -5));
        if (r) list.push(r);
      }
      hit = { mtime, list };
      dayCache.set(key, hit);
    }
    for (const r of hit.list) if (r.day >= sinceDay) out.push(r);
  }
  return out;
}

const lastDays = (now, n) => Array.from({ length: n }, (_, i) => dayOf(addDays(now, i - n + 1)));

/** One row per day, oldest first, for the last `days` days. */
export function readReceiptDays(dir, { days = 365, now = Date.now() } = {}) {
  const list = lastDays(now, days);
  const rows = new Map(list.map((date) => [date, { date, total: 0, commits: 0, sessions: new Set(), byRepo: {}, bySource: {} }]));
  for (const r of readReceipts(dir, { sinceDay: list[0], now })) {
    const row = rows.get(r.day);
    if (!row) continue;
    row.total++;
    row.commits += r.commits.length;
    if (r.session) row.sessions.add(r.session);
    if (r.repo) row.byRepo[r.repo] = (row.byRepo[r.repo] ?? 0) + 1;
    if (r.source) row.bySource[r.source] = (row.bySource[r.source] ?? 0) + 1;
  }
  return list.map((d) => ({ ...rows.get(d), sessions: rows.get(d).sessions.size }));
}

/** The note a receipt path points at: the longest suffix of the path that is a note's vault path. */
function mapFile(file, index) {
  const segs = file.replace(/\\/g, "/").split("/").filter(Boolean);
  for (let i = 0; i < segs.length; i++) { const hit = index.get(segs.slice(i).join("/")); if (hit != null) return hit; }
  return null;
}

export function buildGraph({ vault, receiptsDir = path.join(vault, "Operations", "Work Memory", "receipts"), now = Date.now() }) {
  const scan = scanVault(vault);
  const n = scan.notes.length;
  const heatDays = lastDays(now, 365);
  const actDays = heatDays.slice(-90);
  const actAt = new Map(actDays.map((d, i) => [d, i]));
  const n14From = dayOf(addDays(now, -13));
  const receipts = readReceipts(receiptsDir, { sinceDay: heatDays[0], now });

  const heat = new Map(heatDays.map((date) => [date, { date, total: 0, commits: 0 }]));
  const act = new Map();
  const n14 = new Array(n).fill(0);
  const commits = {};
  const sessions = new Map();
  for (const r of receipts.sort((a, b) => b.at - a.at)) {
    const h = heat.get(r.day);
    if (h) { h.total++; h.commits += r.commits.length; }
    if (r.session) {
      const s = sessions.get(r.session) ?? { ask: false, ticket: false, shipped: false };
      if (r.source !== "external-activity") s.ask = true;
      if (r.ticket) s.ticket = true;
      if (r.commits.length) s.shipped = true;
      sessions.set(r.session, s);
    }
    for (const idx of new Set(r.files.map((f) => mapFile(f, scan.index)).filter((i) => i != null))) {
      if (actAt.has(r.day)) {
        let row = act.get(idx);
        if (!row) act.set(idx, (row = [idx, ...new Array(actDays.length).fill(0)]));
        row[1 + actAt.get(r.day)]++;
      }
      if (r.day >= n14From && r.day <= dayOf(now)) n14[idx]++;
      const list = (commits[idx] ??= []);
      for (const sha of r.commits) if (list.length < 20 && !list.some((c) => c[0] === sha)) list.push([sha, r.day, r.repo]);
    }
  }
  const flow = { asks: 0, tickets: 0, shipped: 0, askToTicket: 0, askToShipped: 0, ticketToShipped: 0 };
  for (const s of sessions.values()) {
    if (s.ask) flow.asks++;
    if (s.ticket) flow.tickets++;
    if (s.shipped) flow.shipped++;
    if (s.ask && s.ticket) flow.askToTicket++;
    if (s.ask && s.shipped) flow.askToShipped++;
    if (s.ticket && s.shipped) flow.ticketToShipped++;
  }
  return {
    kinds: scan.kinds,
    nodes: scan.notes.map((x) => [x.path, scan.kinds.indexOf(x.kind), x.title]),
    links: scan.links,
    start: actDays[0], days: actDays.length,
    act: [...act.values()].sort((a, b) => a[0] - b[0]),
    n14,
    heat: [...heat.values()],
    flow,
    commits,
    aliases: Object.fromEntries(scan.notes.flatMap((x, i) => (x.kind === "customer" || x.kind === "project") && x.aliases.length ? [[i, x.aliases.map(String)]] : [])),
    generated: new Date(now).toISOString(),
  };
}
