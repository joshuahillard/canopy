import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_AUTO, PRESETS, chatKeyOf, groupOf, normalizeAuto, planBoard, newAutoBoard, syncAutoBoards } from "./autoBoards.mjs";
import { parseBoard } from "./board.mjs";

const NOW = Date.parse("2026-11-02T22:00:00Z");
const ses = (key, status, extra = {}) => ({ key, host: key.split(":")[0], status, ask: `ask ${key}`, iterations: 1, project: "canopy", cwd: "C:/x/canopy", model: "claude-opus-5-5", started: "2026-11-02T20:00:00Z", last_seen: "2026-11-02T21:59:00Z", ...extra });
const opts = { origin: "http://localhost:8790", titles: {} };
const where = (board, key) => board.lists.find((l) => l.cards.some((c) => chatKeyOf(c.text) === key))?.title;
const drag = (board, key, to) => {
  const card = board.lists.flatMap((l) => l.cards).find((c) => chatKeyOf(c.text) === key);
  return { ...board, lists: board.lists.map((l) => ({ ...l, cards: l.title === to ? [...l.cards.filter((c) => c !== card), card] : l.cards.filter((c) => c !== card) })) };
};

test("a new chat lands in the column for its status", () => {
  const cfg = normalizeAuto({});
  const r = planBoard(newAutoBoard("canopy", cfg), [ses("A:1", "working"), ses("A:2", "waiting"), ses("A:3", "ended")], cfg, {}, opts);
  assert.equal(where(r.board, "A:1"), "Working");
  assert.equal(where(r.board, "A:2"), "Waiting on you");
  assert.equal(where(r.board, "A:3"), "Done");
  assert.equal(r.board.lists.find((l) => l.title === "Done").cards[0].checked, true);
});

test("a dragged card stays put until its chat status changes, then follows it", () => {
  const cfg = normalizeAuto({});
  let r = planBoard(newAutoBoard("canopy", cfg), [ses("A:1", "working")], cfg, {}, opts);
  const moved = drag(r.board, "A:1", "Idle");
  r = planBoard(moved, [ses("A:1", "working")], cfg, r.mem, opts);
  assert.equal(r.changed, false);
  assert.equal(where(r.board, "A:1"), "Idle");
  r = planBoard(r.board, [ses("A:1", "waiting")], cfg, r.mem, opts);
  assert.equal(where(r.board, "A:1"), "Waiting on you");
});

test("follow manual never moves a card after it is placed", () => {
  const cfg = normalizeAuto({ follow: "manual" });
  let r = planBoard(newAutoBoard("canopy", cfg), [ses("A:1", "working")], cfg, {}, opts);
  r = planBoard(drag(r.board, "A:1", "Idle"), [ses("A:1", "ended")], cfg, r.mem, opts);
  assert.equal(where(r.board, "A:1"), "Idle");
});

test("an archived chat card is not added back", () => {
  const cfg = normalizeAuto({});
  const b = { ...newAutoBoard("canopy", cfg), archive: "***\n\n## Archive\n\n- [ ] [old](http://localhost:8790/?chat=A%3A1)" };
  const r = planBoard(b, [ses("A:1", "working")], cfg, {}, opts);
  assert.equal(where(r.board, "A:1"), undefined);
  assert.equal(r.changed, false);
});

test("titles refresh unless the card text was edited", () => {
  const cfg = normalizeAuto({});
  let r = planBoard(newAutoBoard("canopy", cfg), [ses("A:1", "working")], cfg, {}, opts);
  r = planBoard(r.board, [ses("A:1", "working")], cfg, r.mem, { ...opts, titles: { "A:1": "Better title" } });
  assert.match(r.board.lists[1].cards[0].text, /^\[Better title\]/);
  r.board.lists[1].cards[0] = { ...r.board.lists[1].cards[0], text: "[Mine](http://localhost:8790/?chat=A%3A1)" };
  r = planBoard(r.board, [ses("A:1", "working")], cfg, r.mem, { ...opts, titles: { "A:1": "Newest" } });
  assert.match(r.board.lists[1].cards[0].text, /^\[Mine\]/);
});

test("rebuild applies a new layout and keeps every card", () => {
  let cfg = normalizeAuto({});
  let r = planBoard(newAutoBoard("canopy", cfg), [ses("A:1", "working"), ses("A:2", "idle")], cfg, {}, opts);
  r.board.lists[0].cards.push({ id: "x", text: "my own note", checked: false });
  cfg = normalizeAuto({ columns: PRESETS.simple });
  r = planBoard(r.board, [ses("A:1", "working"), ses("A:2", "idle")], cfg, r.mem, { ...opts, rebuild: true });
  assert.deepEqual(r.board.lists.map((l) => l.title), ["Doing", "Paused", "Done"]);
  assert.equal(where(r.board, "A:1"), "Doing");
  assert.equal(where(r.board, "A:2"), "Paused");
  assert.ok(r.board.lists[0].cards.some((c) => c.text === "my own note"));
});

test("a column added in settings appears on existing boards without a rebuild", () => {
  const cfg = normalizeAuto({});
  const more = normalizeAuto({ columns: [...cfg.columns, { title: "Blocked", statuses: [] }] });
  const r = planBoard(newAutoBoard("canopy", cfg), [], more, {}, opts);
  assert.equal(r.board.lists.at(-1).title, "Blocked");
});

test("group keys and tags", () => {
  const s = ses("MAIN-PC:1", "working", { content_project: "canopy", git_branch: "auto-boards" });
  assert.equal(groupOf(s, "project"), "canopy");
  assert.equal(groupOf(s, "machine"), "MAIN-PC");
  assert.equal(groupOf(s, "model"), "opus-5-5");
  assert.equal(groupOf(s, "single"), "All chats");
  const cfg = normalizeAuto({ tags: { machine: true, branch: true } });
  const r = planBoard(newAutoBoard("x", cfg), [s], cfg, {}, opts);
  assert.match(r.board.lists[1].cards[0].text, / #MAIN-PC #auto-boards$/);
});

test("normalizeAuto rejects bad settings", () => {
  assert.throws(() => normalizeAuto({ groupBy: "x" }));
  assert.throws(() => normalizeAuto({ columns: [] }));
  assert.throws(() => normalizeAuto({ columns: [{ title: "A" }, { title: "a" }] }));
  assert.throws(() => normalizeAuto({ folder: "../out" }));
  assert.deepEqual(normalizeAuto({}), DEFAULT_AUTO);
});

test("sync writes one board per project and skips old chats", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-auto-"));
  try {
    const writeAtomic = (abs, text) => { fs.writeFileSync(abs, text); return true; };
    const ctx = { resolve: (rel) => path.join(dir, rel), writeAtomic, invalidate() {}, memFile: path.join(dir, "mem.json") };
    const state = { sessions: {
      "A:1": ses("A:1", "working"),
      "A:2": ses("A:2", "waiting", { project: "gen3", content_project: "gen3" }),
      "A:3": ses("A:3", "working", { last_seen: "2026-10-01T00:00:00Z" }),
    } };
    const cfg = normalizeAuto({});
    const r = syncAutoBoards(state, cfg, ctx, { ...opts, now: NOW });
    assert.deepEqual(r.boards.map((b) => [b.path, b.cards, b.created]), [["Canopy/Boards/Auto/canopy.md", 1, true], ["Canopy/Boards/Auto/gen3.md", 1, true]]);
    const b = parseBoard(fs.readFileSync(path.join(dir, "Canopy/Boards/Auto/canopy.md"), "utf8"));
    assert.match(b.frontmatter, /canopy-auto: project/);
    assert.equal(where(b, "A:1"), "Working");
    const again = syncAutoBoards(state, cfg, ctx, { ...opts, now: NOW });
    assert.ok(again.boards.every((x) => !x.changed));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a chat whose project changes stays on its first board", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-auto-"));
  try {
    const ctx = { resolve: (rel) => path.join(dir, rel), writeAtomic: (abs, text) => { fs.writeFileSync(abs, text); return true; }, invalidate() {}, memFile: path.join(dir, "mem.json") };
    const cfg = normalizeAuto({});
    syncAutoBoards({ sessions: { "A:1": ses("A:1", "working") } }, cfg, ctx, { ...opts, now: NOW });
    const r = syncAutoBoards({ sessions: { "A:1": ses("A:1", "waiting", { content_project: "other" }) } }, cfg, ctx, { ...opts, now: NOW });
    assert.deepEqual(r.boards.map((b) => b.path), ["Canopy/Boards/Auto/canopy.md"]);
    assert.equal(fs.existsSync(path.join(dir, "Canopy/Boards/Auto/other.md")), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
