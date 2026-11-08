import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

let seq = 0;
// Ids carry this process start, so a restarted server never repeats an id an open board already holds.
const RUN = Date.now().toString(36);
const nextId = (p) => `${p}${RUN}-${(++seq).toString(36)}`;

const CARD = /^- \[([ xX])\] ?(.*)$/;

function splitFrontmatter(lines) {
  let i = 0;
  while (i < lines.length && lines[i].trim() === "") i++;
  if (lines[i] !== "---") return null;
  const end = lines.indexOf("---", i + 1);
  if (end < 0) return null;
  return { fm: lines.slice(i + 1, end), rest: lines.slice(end + 1) };
}

/** The front matter lines of a note, or [] when it has none. */
export const frontLines = (text) => splitFrontmatter(text.replace(/^﻿/, "").split(/\r?\n/))?.fm ?? [];

export function isKanban(text) {
  return frontLines(text).some((l) => /^kanban-plugin\s*:/.test(l));
}

const closes = (line, fence) => {
  const c = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(line);
  return !!c && c[1][0] === fence[0] && c[1].length >= fence.length;
};

/** Marks the lines of each fenced code block, fences included. */
function fencedLines(lines) {
  const fenced = [];
  let inCard = false;
  for (let i = 0, fence = null; i < lines.length; i++) {
    const line = lines[i];
    if (fence) {
      fenced[i] = true;
      if (closes(line, fence)) fence = null;
      continue;
    }
    if (CARD.test(line)) inCard = true;
    else if (line.trim() && !/^\s/.test(line)) inCard = false;
    const f = /^ {0,3}(?:(`{3,})[^`]*$|(~{3,}))/.exec(line);
    if (!f) continue;
    const mark = f[1] ?? f[2];
    // An indented fence under a card whose block stays indented to its closing line is the card's own code block.
    if (inCard && /^\s/.test(line)) {
      let j = i + 1;
      while (j < lines.length && (lines[j].trim() === "" || /^\s/.test(lines[j])) && !closes(lines[j], mark)) j++;
      if (j === lines.length || (/^\s/.test(lines[j]) && closes(lines[j], mark))) { i = j; continue; }
    }
    fence = mark;
    fenced[i] = true;
    inCard = false;
  }
  return fenced;
}

export function parseBoard(text) {
  const bom = text.startsWith("﻿");
  if (bom) text = text.slice(1);
  const eol = /^[^\n]*\r\n/.test(text) ? "\r\n" : "\n";
  const parts = splitFrontmatter(text.split(/\r?\n/));
  const frontmatter = parts ? parts.fm.join("\n") : "";
  const body = parts ? parts.rest : text.split(/\r?\n/);

  // Lines in a fenced code block, fences included, are prose: a `## `, `- [ ]`, `***` or settings line there means nothing, as in Obsidian.
  const fenced = fencedLines(body);

  let settings = null;
  let footer = [];
  let end = body.length;
  // Markers count only at the start of a line; an indented one belongs to a card.
  const s = body.findIndex((l, i) => !fenced[i] && l.trimEnd() === "%% kanban:settings");
  if (s >= 0) {
    const open = body.findIndex((l, i) => i > s && l.trim() !== "");
    const close = open < 0 || !/^```(?:json)?\s*$/.test(body[open].trim()) ? -1 : body.findIndex((l, i) => i > open && /^```\s*$/.test(l.trim()));
    // A settings block without both fences stays in the body as prose, so a save never drops it.
    if (close > open) {
      end = s;
      settings = body.slice(open + 1, close).join("\n");
      // Text after the block's closing %% is kept, so a save writes it back below the settings.
      footer = body.slice(close + 1);
      const mark = footer.findIndex((l) => l.trim() !== "");
      if (mark >= 0 && footer[mark].trim() === "%%") footer = footer.slice(mark + 1);
      while (footer.length && footer[0].trim() === "") footer.shift();
      while (footer.length && footer[footer.length - 1].trim() === "") footer.pop();
    }
  }

  let archive = null;
  const a = body.findIndex((l, i) => i < end && !fenced[i] && l.trimEnd() === "***" && body.slice(i + 1, end).find((x) => x.trim() !== "")?.trim() === "## Archive");
  if (a >= 0) {
    const arch = body.slice(a, end);
    while (arch.length && arch[arch.length - 1].trim() === "") arch.pop();
    archive = arch.join("\n");
    end = a;
  }

  const lists = [];
  const preamble = [];
  let list = null;
  let card = null;
  // A prose line in a list keeps its slot, the number of cards above it, so a save puts it back between the same cards.
  const keep = (line) => {
    if (!list) return preamble.push(line);
    list.extra.push(line);
    list.extraAt.push(list.cards.length);
  };
  const lines = body.slice(0, end);
  const structural = (line) => line.startsWith("## ") || (list && CARD.test(line));
  let prose = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fenced[i]) {
      keep(line);
      card = null;
      prose = true;
      continue;
    }
    if (line.startsWith("## ")) {
      list = { id: nextId("l"), title: line.slice(3).trim(), complete: false, cards: [], extra: [], extraAt: [] };
      lists.push(list);
      card = null;
      prose = false;
      continue;
    }
    const m = list && CARD.exec(line);
    if (m) {
      card = { id: nextId("c"), text: m[2], checked: m[1] !== " " };
      list.cards.push(card);
    } else if (line.trim() === "") {
      const next = lines.slice(i + 1).find((x) => x.trim() !== "");
      if (card && next && /^\s/.test(next)) card.text += "\n";
      else {
        card = null;
        // A blank line between two prose lines separates paragraphs, so it is kept with them.
        if (prose && next !== undefined && !structural(next)) keep(line);
      }
      continue;
    } else if (card && /^\s/.test(line)) {
      card.text += "\n" + line.replace(/^( {1,4}|\t)/, "");
    } else if (list && line === "**Complete**" && !list.cards.length && !list.extra.length) {
      list.complete = true;
    } else {
      keep(line);
      card = null;
      prose = true;
      continue;
    }
    prose = false;
  }
  // Prose after the last card has no slot, so it stays at the end of the list when cards are added.
  for (const l of lists) l.extraAt = l.extraAt.map((n) => (n < l.cards.length ? n : null));
  return { frontmatter, preamble, lists, archive, settings, footer, eol, bom };
}

function resizeCollapse(settings, count) {
  try {
    const obj = JSON.parse(settings);
    const lc = obj?.["list-collapse"];
    if (!Array.isArray(lc) || lc.length === count) return settings;
    obj["list-collapse"] = Array.from({ length: count }, (_, i) => lc[i] ?? false);
    return JSON.stringify(obj);
  } catch {
    return settings;
  }
}

export function serializeBoard(board) {
  const out = ["---", ...(board.frontmatter ? board.frontmatter.split("\n") : []), "---", ""];
  if (board.preamble?.length) out.push(...board.preamble, "");
  // Lists follow the Obsidian Kanban plugin's own laneToMd, so a save from either app writes the same spacing.
  for (const list of board.lists) {
    out.push(`## ${list.title}`, "");
    if (list.complete) out.push("**Complete**");
    // A prose line goes back to its slot (cards above it); no slot, or a slot past the last card, means the end of the list.
    const extra = list.extra ?? [];
    const fence = fencedLines(extra);
    const slot = (i) => {
      const at = list.extraAt?.[i];
      const n = Number.isInteger(at) && at >= 0 ? Math.min(at, list.cards.length) : list.cards.length;
      // Obsidian reads **Complete** above a list's first card as its marker, so that prose line goes below the first card.
      return n === 0 && list.cards.length && !list.complete && !fence[i] && extra[i] === "**Complete**" ? 1 : n;
    };
    const prose = (n) => {
      const lines = extra.filter((_, i) => slot(i) === n);
      const last = n === list.cards.length;
      if (lines.length) out.push(...(n || last ? [""] : []), ...lines, ...(last ? [] : [""]));
    };
    list.cards.forEach((c, n) => {
      prose(n);
      const [first, ...more] = String(c.text).split("\n");
      out.push(`- [${c.checked ? "x" : " "}] ${first}`, ...more.map((l) => (l ? "    " + l : "")));
    });
    prose(list.cards.length);
    out.push("", "");
  }
  if (board.archive != null) out.push(...board.archive.split("\n"), "");
  if (board.settings != null) {
    out.push("%% kanban:settings", "```", ...resizeCollapse(board.settings, board.lists.length).split("\n"), "```", "%%", "");
    if (board.footer?.length) out.push(...board.footer, "");
  }
  const eol = board.eol === "\r\n" ? "\r\n" : "\n";
  return (board.bom ? "﻿" : "") + out.join(eol);
}

export const sha1 = (buf) => createHash("sha1").update(buf).digest("hex");

/** One line of card text as the board shows it: links by label, tags and dates removed. */
export function plainCardText(line) {
  return line
    .replace(/\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g, (_, target, label) => (label ?? "").trim() || target.trim())
    .replace(/\[([^\]]*)\]\([^)\s]+\)/g, "$1")
    .replace(/@@?\{[^}]*\}/g, "")
    .replace(/(^|\s)#[\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*/gu, "$1")
    .replace(/\s+/g, " ")
    .replace(/^\s*[·•\-:]\s*|\s*[·•\-:]\s*$/g, "")
    .trim();
}

// Parsed boards by file and mtime, so a palette search re-reads only files that changed.
const parsed = new Map();
function* kanbanFiles(ctx) {
  for (const f of ctx.allMarkdown()) {
    if (ctx.skipPrefix && f.path.startsWith(ctx.skipPrefix)) continue;
    let hit = parsed.get(f.abs);
    if (!hit || hit.mtime !== f.mtime) {
      let text;
      try { text = fs.readFileSync(f.abs, "utf8"); } catch { continue; }
      const b = isKanban(text) ? parseBoard(text) : null;
      const title = b && (/^title:\s*(.+)$/m.exec(b.frontmatter)?.[1].trim().replace(/^["']|["']$/g, "") || path.basename(f.path, ".md"));
      parsed.set(f.abs, hit = { mtime: f.mtime, b, title });
    }
    if (hit.b) yield { f, b: hit.b, title: hit.title };
  }
}

const DEFAULT_LISTS = ["Backlog", "Doing", "Review", "Done"];

// ctx: { json, readBody, vaultPath, boardsFolder, resolve(rel) -> abs (throws {status}), allMarkdown() -> [{ path, abs, mtime }], writeAtomic(abs, text), invalidate() }
export async function boardRoute(req, res, url, ctx) {
  const { json } = ctx;
  const p = url.pathname;
  const load = (rel) => {
    const abs = ctx.resolve(rel);
    const buf = fs.readFileSync(abs);
    return { path: rel, version: sha1(buf), mtime: fs.statSync(abs).mtimeMs, board: parseBoard(buf.toString("utf8")) };
  };

  if (p === "/api/boards" && req.method === "GET") {
    const boards = [];
    for (const { f, b, title } of kanbanFiles(ctx)) {
      boards.push({ path: f.path, title, lists: b.lists.length, cards: b.lists.reduce((n, l) => n + l.cards.length, 0), mtime: f.mtime });
    }
    boards.sort((x, y) => y.mtime - x.mtime);
    return json(res, 200, { boards });
  }

  if (p === "/api/boards/search" && req.method === "GET") {
    const terms = (url.searchParams.get("q") ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
    const limit = Math.max(1, Math.min(50, Number(url.searchParams.get("limit")) || 20));
    const results = [];
    if (terms.join(" ").length < 2) return json(res, 200, { results });
    for (const { f, b, title } of kanbanFiles(ctx)) {
      b.lists.forEach((l, listIndex) => l.cards.forEach((c, cardIndex) => {
        const hay = c.text.toLowerCase();
        if (results.length >= limit || !terms.every((t) => hay.includes(t))) return;
        const plain = c.text.split("\n").map(plainCardText);
        const snippet = plain.filter(Boolean).join(" ");
        results.push({ path: f.path, board: title, list: l.title, listIndex, cardIndex, text: c.text, title: plain[0] || snippet, snippet: snippet.length > 140 ? snippet.slice(0, 139) + "…" : snippet });
      }));
      if (results.length >= limit) break;
    }
    return json(res, 200, { results });
  }

  if (p === "/api/boards" && req.method === "POST") {
    const body = await ctx.readBody(req, res);
    if (!body) return;
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title || /[\\/:*?"<>|#^[\]]/.test(title) || title.startsWith(".")) return json(res, 400, { error: "Board title is empty or has characters a file name cannot use." });
    const names = Array.isArray(body.lists) && body.lists.length ? body.lists.map(String) : DEFAULT_LISTS;
    const rel = `${ctx.boardsFolder}/${title}.md`;
    const abs = ctx.resolve(rel);
    if (fs.existsSync(abs)) return json(res, 409, { error: "A board with that name already exists." });
    const board = {
      frontmatter: `title: ${JSON.stringify(title)}\naliases: [${JSON.stringify(title)}]\nkanban-plugin: basic`,
      lists: names.map((t) => ({ id: nextId("l"), title: t, complete: t === "Done", cards: [] })),
      archive: null,
      settings: JSON.stringify({ "kanban-plugin": "basic", "list-collapse": names.map(() => false), "new-card-insertion-method": "append" }),
      eol: "\n",
      bom: false,
    };
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    ctx.writeAtomic(abs, serializeBoard(board));
    ctx.invalidate();
    return json(res, 201, load(rel));
  }

  if (p === "/api/boards/file") {
    const rel = url.searchParams.get("path") ?? "";
    const abs = ctx.resolve(rel);
    if (req.method === "GET") {
      if (!fs.existsSync(abs)) return json(res, 404, { error: "That board file does not exist." });
      const cur = load(rel);
      if (!isKanban(fs.readFileSync(abs, "utf8"))) return json(res, 400, { error: "That file is not a Kanban board." });
      return json(res, 200, cur);
    }
    if (req.method === "PUT") {
      const body = await ctx.readBody(req, res);
      if (!body) return;
      if (!body.board || !Array.isArray(body.board.lists)) return json(res, 400, { error: "The board is missing." });
      if (!fs.existsSync(abs)) return json(res, 404, { error: "That board file does not exist." });
      const cur = load(rel);
      if (!isKanban(fs.readFileSync(abs, "utf8"))) return json(res, 400, { error: "That file is not a Kanban board." });
      if (cur.version !== body.version) return json(res, 409, { error: "The board changed on disk. Reload it.", current: cur });
      if (!ctx.writeAtomic(abs, serializeBoard(body.board), cur.version)) return json(res, 409, { error: "The board changed on disk. Reload it.", current: load(rel) });
      ctx.invalidate();
      return json(res, 200, load(rel));
    }
    if (req.method === "DELETE") {
      if (!fs.existsSync(abs)) return json(res, 404, { error: "That board file does not exist." });
      if (!isKanban(fs.readFileSync(abs, "utf8"))) return json(res, 400, { error: "That file is not a Kanban board." });
      fs.unlinkSync(abs);
      ctx.invalidate();
      return json(res, 200, { deleted: rel });
    }
  }
  return json(res, 404, { error: "Not found." });
}
