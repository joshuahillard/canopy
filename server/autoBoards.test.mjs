import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_AUTO, PRESETS, runSessions, chatKeyOf, chatKeysOf, groupOf, normalizeAuto, planBoard, newAutoBoard, syncAutoBoards } from "./autoBoards.mjs";
import { parseBoard, serializeBoard } from "./board.mjs";
import { createVault } from "./vault.mjs";

const NOW = Date.parse("2026-11-02T22:00:00Z");
const ses = (key, status, extra = {}) => ({ key, host: key.split(":")[0], status, ask: `job${key.replace(/\W/g, "")} run`, iterations: 1, project: "canopy", content_project: "canopy", cwd: "C:/x/canopy", model: "claude-opus-5-5", started: "2026-11-02T20:00:00Z", last_seen: "2026-11-02T21:59:00Z", ...extra });
const opts = { origin: "http://localhost:8790", titles: {} };
const where = (board, key) => board.lists.find((l) => l.cards.some((c) => chatKeyOf(c.text) === key))?.title;
const drag = (board, key, to) => {
  const card = board.lists.flatMap((l) => l.cards).find((c) => chatKeyOf(c.text) === key);
  return { ...board, lists: board.lists.map((l) => ({ ...l, cards: l.title === to ? [...l.cards.filter((c) => c !== card), card] : l.cards.filter((c) => c !== card) })) };
};

test("a new chat lands in the column for its status", () => {
  const cfg = normalizeAuto({});
  const r = planBoard(newAutoBoard("canopy", cfg), [ses("A:1", "working"), ses("A:2", "waiting"), ses("A:3", "ended")], cfg, {}, opts);
  assert.equal(where(r.board, "A:1"), "Doing");
  assert.equal(where(r.board, "A:2"), "Waiting on you");
  assert.equal(where(r.board, "A:3"), "Done");
  assert.equal(r.board.lists.find((l) => l.title === "Done").cards[0].checked, true);
});

test("a dragged card stays put until its chat status changes, then follows it", () => {
  const cfg = normalizeAuto({});
  let r = planBoard(newAutoBoard("canopy", cfg), [ses("A:1", "working")], cfg, {}, opts);
  const moved = drag(r.board, "A:1", "To do");
  r = planBoard(moved, [ses("A:1", "working")], cfg, r.mem, opts);
  assert.equal(r.changed, false);
  assert.equal(where(r.board, "A:1"), "To do");
  r = planBoard(r.board, [ses("A:1", "waiting")], cfg, r.mem, opts);
  assert.equal(where(r.board, "A:1"), "Waiting on you");
});

test("follow manual never moves a card after it is placed", () => {
  const cfg = normalizeAuto({ follow: "manual" });
  let r = planBoard(newAutoBoard("canopy", cfg), [ses("A:1", "working")], cfg, {}, opts);
  r = planBoard(drag(r.board, "A:1", "To do"), [ses("A:1", "ended")], cfg, r.mem, opts);
  assert.equal(where(r.board, "A:1"), "To do");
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
  assert.match(r.board.lists[1].cards[0].text, /^Better title\n\[Better title\]/);
  r.board.lists[1].cards[0] = { ...r.board.lists[1].cards[0], text: "Mine\n[Mine](http://localhost:8790/?chat=A%3A1)" };
  r = planBoard(r.board, [ses("A:1", "working")], cfg, r.mem, { ...opts, titles: { "A:1": "Newest" } });
  assert.match(r.board.lists[1].cards[0].text, /^Mine\n/);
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
  assert.match(r.board.lists[1].cards[0].text, /^auto-boards #MAIN-PC #auto-boards\n\[/);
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
    assert.equal(where(b, "A:1"), "Doing");
    const again = syncAutoBoards(state, cfg, ctx, { ...opts, now: NOW });
    assert.ok(again.boards.every((x) => !x.changed));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

const cardsOf = (dir, name) => { const p = path.join(dir, "Canopy/Boards/Auto", name); return fs.existsSync(p) ? parseBoard(fs.readFileSync(p, "utf8")).lists.flatMap((l) => l.cards.map((c) => c.text)) : null; };
const mkCtx = (dir) => ({ resolve: (rel) => path.join(dir, rel), writeAtomic: (abs, text) => { fs.writeFileSync(abs, text); return true; }, invalidate() {}, memFile: path.join(dir, "mem.json") });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "canopy-auto-"));
const sync = (st, cfg, ctx) => syncAutoBoards(st, cfg, ctx, { ...opts, now: NOW });

test("a chat whose project changes moves to the new project board and leaves the old one", () => {
  const dir = tmp();
  try {
    const ctx = mkCtx(dir), cfg = normalizeAuto({});
    sync({ sessions: { "A:1": ses("A:1", "working", { content_project: "Library Nook" }), "A:2": ses("A:2", "working", { content_project: "Library Nook" }) } }, cfg, ctx);
    assert.equal(cardsOf(dir, "Library Nook.md").length, 2);
    sync({ sessions: { "A:1": ses("A:1", "working", { content_project: "Canopy" }), "A:2": ses("A:2", "working", { content_project: "Library Nook" }) } }, cfg, ctx);
    assert.equal(cardsOf(dir, "Canopy.md").length, 1);
    assert.ok(cardsOf(dir, "Canopy.md")[0].includes("chat=A%3A1"));
    const old = cardsOf(dir, "Library Nook.md");
    assert.equal(old.length, 1);
    assert.ok(!old[0].includes("chat=A%3A1") && old[0].includes("chat=A%3A2"));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a hand-edited card is left alone when its chat moves", () => {
  const dir = tmp();
  try {
    const ctx = mkCtx(dir), cfg = normalizeAuto({});
    sync({ sessions: { "A:1": ses("A:1", "working", { content_project: "Library Nook" }) } }, cfg, ctx);
    const f = path.join(dir, "Canopy/Boards/Auto/Library Nook.md");
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace("- [ ] ", "- [ ] my note "));
    sync({ sessions: { "A:1": ses("A:1", "working", { content_project: "Canopy" }) } }, cfg, ctx);
    const old = cardsOf(dir, "Library Nook.md");
    assert.equal(old.length, 1);
    assert.match(old[0], /my note/);
    assert.ok(old[0].includes("chat=A%3A1"));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

const OLD = { last_seen: "2026-10-01T00:00:00Z" };
const readBoard = (dir) => parseBoard(fs.readFileSync(path.join(dir, "Canopy/Boards/Auto/canopy.md"), "utf8"));

test("a card with one live chat keeps its aged-out chat link; a fully aged-out card moves to Done once", () => {
  const dir = tmp();
  try {
    const ctx = mkCtx(dir), cfg = normalizeAuto({});
    const x = (k, e = {}) => ses(k, "working", { git_branch: "x", ...e });
    sync({ sessions: { "A:1": ses("A:1", "working"), "A:2": x("A:2"), "A:3": x("A:3") } }, cfg, ctx);
    assert.equal(where(readBoard(dir), "A:1"), "Doing");
    const r1 = sync({ sessions: { "A:1": ses("A:1", "working", OLD), "A:2": x("A:2"), "A:3": x("A:3", OLD) } }, cfg, ctx);
    assert.equal(where(readBoard(dir), "A:1"), "Done");
    assert.equal(where(readBoard(dir), "A:2"), "Doing");
    assert.equal(r1.boards[0].changed, true);
    const again = sync({ sessions: { "A:1": ses("A:1", "working", OLD), "A:2": x("A:2"), "A:3": x("A:3", OLD) } }, cfg, ctx);
    assert.equal(again.boards[0].changed, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("an aged-out card Josh edited is not moved", () => {
  const dir = tmp();
  try {
    const ctx = mkCtx(dir), cfg = normalizeAuto({});
    sync({ sessions: { "A:1": ses("A:1", "working"), "A:2": ses("A:2", "working") } }, cfg, ctx);
    const f = path.join(dir, "Canopy/Boards/Auto/canopy.md");
    fs.writeFileSync(f, fs.readFileSync(f, "utf8").replace("- [ ] jobA1 run", "- [ ] my note"));
    sync({ sessions: { "A:1": ses("A:1", "working", OLD), "A:2": ses("A:2", "working") } }, cfg, ctx);
    assert.equal(where(readBoard(dir), "A:1"), "Doing");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a card whose memory is lost or has no column still moves to its status column", () => {
  const cfg = normalizeAuto({});
  const r = planBoard(newAutoBoard("c", cfg), [ses("A:1", "waiting")], cfg, {}, opts);
  assert.equal(where(planBoard(r.board, [ses("A:1", "working")], cfg, {}, opts).board, "A:1"), "Doing");
  const legacy = { "A:1": { status: "working", text: r.mem["A:1"].text } };
  assert.equal(where(planBoard(r.board, [ses("A:1", "working")], cfg, legacy, opts).board, "A:1"), "Doing");
});

test("a card still in the column the server put it in moves when the status column differs", () => {
  const cfg = normalizeAuto({});
  let r = planBoard(newAutoBoard("c", cfg), [ses("A:1", "working")], cfg, {}, opts);
  r.mem["A:1"] = { ...r.mem["A:1"], list: "Waiting on you" };
  r = planBoard(drag(r.board, "A:1", "Waiting on you"), [ses("A:1", "working")], cfg, r.mem, opts);
  assert.equal(where(r.board, "A:1"), "Doing");
  assert.equal(r.mem["A:1"].list, "Doing");
});

test("a dragged card waits for a status change, then moves and follows again", () => {
  const cfg = normalizeAuto({});
  let r = planBoard(newAutoBoard("c", cfg), [ses("A:1", "working")], cfg, {}, opts);
  r = planBoard(drag(r.board, "A:1", "To do"), [ses("A:1", "working")], cfg, r.mem, opts);
  assert.equal(where(r.board, "A:1"), "To do");
  r = planBoard(r.board, [ses("A:1", "ended")], cfg, r.mem, opts);
  assert.equal(where(r.board, "A:1"), "Done");
  r = planBoard(r.board, [ses("A:1", "waiting")], cfg, r.mem, opts);
  assert.equal(where(r.board, "A:1"), "Waiting on you");
});

test("untitled chats never join by title; loose joins need two shared words and half overlap", () => {
  const cfg = normalizeAuto({});
  const count = (titles) => planBoard(newAutoBoard("c", cfg), ["A:1", "A:2"].map((k) => ses(k, "idle", { ask: "" })), cfg, {}, { ...opts, titles }).board.lists.flatMap((l) => l.cards).length;
  assert.equal(count({}), 2);
  assert.equal(count({ "A:1": "Untitled chat", "A:2": "Untitled chat" }), 2);
  assert.equal(count({ "A:1": "tree", "A:2": "tree" }), 2);
  assert.equal(count({ "A:1": "board columns sorting", "A:2": "board columns layout" }), 1);
  assert.equal(count({ "A:1": "board columns sorting logic", "A:2": "board columns layout design" }), 2);
});

test("a chat whose branch equals another chat's topic_feature joins it", () => {
  const cfg = normalizeAuto({});
  const l = [ses("A:1", "idle", { topic_feature: "Flow-Tree" }), ses("A:2", "idle", { git_branch: "flow-tree" })];
  assert.equal(planBoard(newAutoBoard("c", cfg), l, cfg, {}, opts).board.lists.flatMap((x) => x.cards).length, 1);
});

const sep = [ses("A:1", "working", { ask: "alpha one" }), ses("A:2", "waiting", { ask: "zeta two" })];
const onBranch = sep.map((s) => ({ ...s, git_branch: "x" }));

test("one card per cluster: a second server-written card is merged away and its memory dropped", () => {
  const cfg = normalizeAuto({});
  let r = planBoard(newAutoBoard("c", cfg), sep, cfg, {}, opts);
  assert.equal(r.board.lists.flatMap((x) => x.cards).length, 2);
  r = planBoard(r.board, onBranch, cfg, r.mem, opts);
  const cards = r.board.lists.flatMap((x) => x.cards);
  assert.equal(cards.length, 1);
  assert.deepEqual(chatKeysOf(cards[0].text).sort(), ["A:1", "A:2"]);
  assert.deepEqual(Object.keys(r.mem), ["A:1"]);
  assert.equal(where(r.board, "A:1"), "Waiting on you");
});

test("a kept card Josh edited gains the missing chat links; his other duplicate card is not removed", () => {
  const cfg = normalizeAuto({});
  let r = planBoard(newAutoBoard("c", cfg), sep, cfg, {}, opts);
  const edit = (key, text) => { for (const l of r.board.lists) l.cards = l.cards.map((c) => (chatKeyOf(c.text) === key ? { ...c, text } : c)); };
  edit("A:1", "mine\n[a](http://localhost:8790/?chat=A%3A1)");
  edit("A:2", "also mine\n[z](http://localhost:8790/?chat=A%3A2)");
  const both = planBoard(r.board, onBranch, cfg, r.mem, opts);
  assert.equal(both.board.lists.flatMap((x) => x.cards).length, 2);
  r = planBoard(newAutoBoard("c", cfg), sep, cfg, {}, opts);
  edit("A:1", "mine\n[a](http://localhost:8790/?chat=A%3A1)");
  r = planBoard(r.board, onBranch, cfg, r.mem, opts);
  const cards = r.board.lists.flatMap((x) => x.cards);
  assert.equal(cards.length, 1);
  assert.match(cards[0].text, /^mine\n/);
  assert.deepEqual(chatKeysOf(cards[0].text).sort(), ["A:1", "A:2"]);
});

test("when a cluster id changes, the orphaned memory entry is deleted", () => {
  const cfg = normalizeAuto({});
  let r = planBoard(newAutoBoard("c", cfg), [ses("A:2", "idle", { git_branch: "x" })], cfg, {}, opts);
  assert.deepEqual(Object.keys(r.mem), ["A:2"]);
  r = planBoard(r.board, [ses("A:1", "idle", { git_branch: "x" }), ses("A:2", "idle", { git_branch: "x" })], cfg, r.mem, opts);
  assert.deepEqual(Object.keys(r.mem), ["A:1"]);
  assert.equal(r.board.lists.flatMap((x) => x.cards).length, 1);
});

test("an unedited card refreshes its title line when its chat set changes", () => {
  const cfg = normalizeAuto({});
  const titles = { "A:1": "alpha beta gamma", "A:2": "alpha beta gamma two" };
  let r = planBoard(newAutoBoard("c", cfg), [ses("A:1", "idle")], cfg, {}, { ...opts, titles });
  r = planBoard(r.board, [ses("A:1", "idle"), ses("A:2", "idle", { started: "2026-11-02T19:00:00Z" })], cfg, r.mem, { ...opts, titles });
  const cards = r.board.lists.flatMap((x) => x.cards);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].text.split("\n")[0], "alpha beta gamma two");
});

// Fixtures from anonymized real chats.
const VAULT = "C:/Users/x/Documents/Library Nook";
const real = (n, title, extra = {}) => ses(`A:${n}`, "working", { ask: title, content_project: "Canopy", ...extra });
const REAL_TITLES = {
  "A:1": "Kanban Board Auto-Creation", "A:2": "Sub-agent flow tree view", "A:3": "Release 0.2.3 Push and Updater",
  "A:4": "Canopy 0.2.4 Release Publish", "A:5": "Chat list order and homepage", "A:6": "VM Setup for Testing Environments",
  "A:7": "Windows Activation Reappears", "A:8": "Ping-Only Reply Test", "A:9": "Greeting Chat Start", "A:10": "Create made.txt and b.txt files",
};
const realState = () => ({ sessions: {
  "A:1": real(1, REAL_TITLES["A:1"], { git_branch: "auto-boards", started: "2026-11-02T20:00:00Z" }),
  "A:2": real(2, REAL_TITLES["A:2"], { git_branch: "flow-tree" }),
  "A:3": real(3, REAL_TITLES["A:3"], { git_branch: "main" }),
  "A:4": real(4, REAL_TITLES["A:4"], { git_branch: "HEAD", status: "ended" }),
  "A:5": real(5, REAL_TITLES["A:5"], { git_branch: "auto-boards", started: "2026-11-02T20:30:00Z", status: "waiting" }),
  "A:6": real(6, REAL_TITLES["A:6"], { content_project: "Library Nook", cwd: `${VAULT}/Operations/Handoff` }),
  "A:7": real(7, REAL_TITLES["A:7"], { content_project: "Library Nook", cwd: `${VAULT}/10 Hub` }),
  "A:8": real(8, REAL_TITLES["A:8"], { cwd: "C:/Temp/probe/default", topic_drop: true, content_project: undefined }),
  "A:9": real(9, REAL_TITLES["A:9"], { cwd: "C:/Temp/probe/plan", content_project: undefined, project: "plan" }),
  "A:10": real(10, REAL_TITLES["A:10"], { cwd: "C:/Temp/probe/acceptEdits", content_project: undefined, project: "acceptEdits" }),
} });
const withVault = (fn) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-auto-"));
  const ctx = { resolve: (rel) => path.join(dir, rel), writeAtomic: (abs, text) => { fs.writeFileSync(abs, text); return true; }, invalidate() {}, memFile: path.join(dir, "mem.json") };
  try { return fn(dir, ctx); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
};
const A = "Canopy/Boards/Auto";

test("no board is named for a mode, scratch folder or vault subfolder; drop chats are skipped", () => withVault((dir, ctx) => {
  const cfg = normalizeAuto({});
  const r = syncAutoBoards(realState(), cfg, ctx, { ...opts, titles: REAL_TITLES, now: NOW });
  assert.deepEqual(r.boards.map((b) => b.path), [`${A}/Canopy.md`, `${A}/Library Nook.md`, `${A}/Unsorted.md`]);
  assert.deepEqual(r.projects, ["Canopy", "Library Nook", "Unsorted"]);
  const files = fs.readdirSync(path.join(dir, A));
  for (const bad of ["plan", "default", "acceptEdits", "probe", "Handoff", "10 Hub"]) assert.ok(!files.some((f) => f.startsWith(bad)), bad);
  const text = fs.readFileSync(path.join(dir, A, "Canopy.md"), "utf8");
  assert.ok(!text.includes("Ping-Only") && !text.includes("Greeting") && !text.includes("made.txt"));
  const unsorted = fs.readFileSync(path.join(dir, A, "Unsorted.md"), "utf8");
  assert.ok(unsorted.includes("Greeting") && unsorted.includes("made.txt") && !unsorted.includes("Ping-Only"));
}));

test("two chats on one branch make one card with two links; main and HEAD do not cluster", () => withVault((dir, ctx) => {
  const cfg = normalizeAuto({});
  syncAutoBoards(realState(), cfg, ctx, { ...opts, titles: REAL_TITLES, now: NOW });
  const b = parseBoard(fs.readFileSync(path.join(dir, A, "Canopy.md"), "utf8"));
  const cards = b.lists.flatMap((l) => l.cards);
  const feature = cards.find((c) => chatKeysOf(c.text).includes("A:1"));
  assert.deepEqual(chatKeysOf(feature.text).sort(), ["A:1", "A:5"]);
  assert.equal(feature.text.split("\n")[0], "auto-boards");
  assert.equal(feature.text.split("\n").length, 3);
  assert.equal(where(b, "A:1"), "Waiting on you");
  assert.equal(cards.length, 3);
  assert.equal(where(b, "A:3"), "Doing");
  assert.deepEqual(chatKeysOf(cards.find((c) => chatKeysOf(c.text).includes("A:4")).text).sort(), ["A:3", "A:4"]);
}));

test("title overlap and topic_feature cluster chats without a branch", () => {
  const cfg = normalizeAuto({});
  const titles = { "A:1": "Sub-agent flow tree view", "A:2": "Sub-agent flow tree view fix", "A:3": "Windows Activation Reappears" };
  const l = [ses("A:1", "idle"), ses("A:2", "idle"), ses("A:3", "idle")];
  const r = planBoard(newAutoBoard("c", cfg), l, cfg, {}, { ...opts, titles });
  assert.equal(r.board.lists[0].cards.length, 2);
  const s2 = [ses("A:1", "idle", { topic_feature: "Tree" }), ses("A:2", "idle", { topic_feature: "tree" })];
  const r2 = planBoard(newAutoBoard("c", cfg), s2, cfg, {}, opts);
  assert.equal(r2.board.lists[0].cards.length, 1);
  assert.equal(r2.board.lists[0].cards[0].text.split("\n")[0], "Tree");
});

test("a card's column follows its most urgent chat and a hand edit is kept", () => {
  const cfg = normalizeAuto({});
  const mk = (a, b) => [ses("A:1", a, { git_branch: "x" }), ses("A:2", b, { git_branch: "x" })];
  let r = planBoard(newAutoBoard("c", cfg), mk("ended", "ended"), cfg, {}, opts);
  assert.equal(where(r.board, "A:1"), "Done");
  r = planBoard(r.board, mk("ended", "working"), cfg, r.mem, opts);
  assert.equal(where(r.board, "A:1"), "Doing");
  r = planBoard(r.board, mk("waiting", "working"), cfg, r.mem, opts);
  assert.equal(where(r.board, "A:1"), "Waiting on you");
  const i = r.board.lists.findIndex((x) => x.title === "Waiting on you");
  r.board.lists[i].cards[0] = { ...r.board.lists[i].cards[0], text: "my notes\n[a](http://localhost:8790/?chat=A%3A1)" };
  r = planBoard(r.board, mk("idle", "idle"), cfg, r.mem, opts);
  assert.equal(where(r.board, "A:1"), "To do");
  assert.match(r.board.lists[0].cards[0].text, /^my notes\n/);
});

test("migration archives old boards once, deletes nothing, and a second sync changes nothing", () => withVault((dir, ctx) => {
  const folder = path.join(dir, A);
  fs.mkdirSync(path.join(folder, "Archive"), { recursive: true });
  const old = "---\ntitle: acceptEdits\nkanban-plugin: basic\ncanopy-auto: project\n---\n\n## Waiting on you\n\n- [ ] [x](http://localhost:8790/?chat=Z%3A1)\n";
  fs.writeFileSync(path.join(folder, "acceptEdits.md"), old);
  fs.writeFileSync(path.join(folder, "Handoff.md"), old);
  fs.writeFileSync(path.join(folder, "Archive", "Handoff.md"), "earlier");
  fs.writeFileSync(path.join(folder, "Canopy.md"), "---\ntitle: Canopy\nkanban-plugin: basic\ncanopy-auto: project\n---\n\n## Waiting\n\n- [ ] [old-card](http://localhost:8790/?chat=Z%3A9)\n");
  fs.writeFileSync(path.join(folder, "mine.md"), "---\ntitle: mine\n---\nnot an auto board");
  const cfg = normalizeAuto({});
  const r = syncAutoBoards(realState(), cfg, ctx, { ...opts, titles: REAL_TITLES, now: NOW });
  assert.deepEqual(r.archived.sort(), [`${A}/Archive/Canopy.md`, `${A}/Archive/Handoff 2.md`, `${A}/Archive/acceptEdits.md`]);
  assert.match(fs.readFileSync(path.join(folder, "Canopy.md"), "utf8"), /Kanban Board Auto-Creation/);
  assert.ok(!fs.readFileSync(path.join(folder, "Canopy.md"), "utf8").includes("old-card"));
  assert.equal(fs.readFileSync(path.join(folder, "Archive", "Handoff.md"), "utf8"), "earlier");
  assert.equal(fs.readFileSync(path.join(folder, "Archive", "Handoff 2.md"), "utf8"), old);
  assert.ok(fs.existsSync(path.join(folder, "mine.md")));
  assert.ok(!fs.existsSync(path.join(folder, "acceptEdits.md")));
  assert.match(fs.readFileSync(path.join(folder, "Canopy.md"), "utf8"), /canopy-auto-v: 2/);
  const before = fs.readdirSync(folder).sort().join();
  const again = syncAutoBoards(realState(), cfg, ctx, { ...opts, titles: REAL_TITLES, now: NOW });
  assert.deepEqual(again.archived, []);
  assert.ok(again.boards.every((x) => !x.changed));
  assert.equal(fs.readdirSync(folder).sort().join(), before);
}));

test("skipProjects, hideTrivial and hideScheduled filter chats", () => withVault((dir, ctx) => {
  const st = realState();
  st.sessions["A:11"] = real(11, "Scheduled daily brief", { content_project: "Canopy" });
  st.sessions["A:12"] = real(12, "No prompt", { ask: "", iterations: 0 });
  let cfg = normalizeAuto({ skipProjects: ["library nook"], hideScheduled: true });
  let r = syncAutoBoards(st, cfg, ctx, { ...opts, titles: REAL_TITLES, now: NOW });
  assert.deepEqual(r.boards.map((b) => b.title), ["Canopy", "Unsorted"]);
  assert.deepEqual(r.projects, ["Canopy", "Library Nook", "Unsorted"]);
  const text = fs.readFileSync(path.join(dir, A, "Canopy.md"), "utf8");
  assert.ok(!text.includes("Scheduled daily") && !text.includes("No prompt"));
  assert.throws(() => normalizeAuto({ skipProjects: [1] }));
  assert.throws(() => normalizeAuto({ skipProjects: Array(101).fill("a") }));
  cfg = normalizeAuto({ hideTrivial: false });
  r = syncAutoBoards(st, cfg, ctx, { ...opts, titles: REAL_TITLES, now: NOW });
  assert.ok(fs.readFileSync(path.join(dir, A, "Canopy.md"), "utf8").includes("Scheduled daily"));
}));

test("dry run lists projects and writes nothing", () => withVault((dir) => {
  const ctx = { resolve: () => { throw new Error("resolve called"); }, writeAtomic: () => { throw new Error("write"); }, invalidate() { throw new Error("inv"); }, memFile: path.join(dir, "mem.json") };
  const r = syncAutoBoards(realState(), normalizeAuto({ skipProjects: ["Canopy"] }), ctx, { ...opts, titles: REAL_TITLES, now: NOW, dry: true });
  assert.deepEqual(r, { boards: [], archived: [], projects: ["Canopy", "Library Nook", "Unsorted"] });
  assert.deepEqual(fs.readdirSync(dir), []);
}));

test("project grouping ignores cwd and project; no content_project goes to Unsorted", () => {
  const s = ses("A:1", "idle", { content_project: undefined, project: "Memory", cwd: "C:/vault/Operations" });
  assert.equal(groupOf(s, "project"), "Unsorted");
  assert.equal(groupOf({ ...s, topic_drop: true }, "project"), null);
  assert.equal(groupOf({ ...s, content_project: " Canopy " }, "project"), "Canopy");
});

test("an old board with unchanged project is archived and rebuilt fresh", () => withVault((dir, ctx) => {
  const folder = path.join(dir, A);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "Reports.md"), "---\ntitle: Reports\ncanopy-auto: project\n---\n\n## Idle\n");
  const r = syncAutoBoards(realState(), normalizeAuto({}), ctx, { ...opts, titles: REAL_TITLES, now: NOW });
  assert.ok(r.archived.includes(`${A}/Archive/Reports.md`));
  assert.ok(!fs.existsSync(path.join(folder, "Reports.md")));
}));

test("card titles drop a Title: lead and fall back from the project name or empty", () => {
  const cfg = normalizeAuto({});
  const l = [
    ses("A:1", "idle", { content_project: "Library Nook", ask: "Plan the vault cleanup\nmore" }),
    ses("A:2", "idle", { content_project: "Library Nook", ask: "" }),
    ses("A:3", "idle", { content_project: "Library Nook", ask: "Something" }),
  ];
  const titles = { "A:1": "Library Nook", "A:2": "Title: ", "A:3": "Title: Session history inquiry" };
  const r = planBoard(newAutoBoard("c", cfg), l, cfg, {}, { ...opts, titles });
  const text = r.board.lists[0].cards.map((c) => c.text.split("\n")[0]).sort();
  assert.deepEqual(text, ["Plan the vault cleanup", "Session history inquiry", "Untitled chat"]);
});

test("feature title: topic_feature, then a real branch, then the cleaned earliest title", () => {
  const cfg = normalizeAuto({});
  const head = (extra) => planBoard(newAutoBoard("c", cfg), [ses("A:1", "idle", extra)], cfg, {}, { ...opts, titles: { "A:1": "Title: Fix the thing" } }).board.lists[0].cards[0].text.split("\n")[0];
  assert.equal(head({ topic_feature: "Tree", git_branch: "x" }), "Tree");
  assert.equal(head({ git_branch: "flow-tree" }), "flow-tree");
  assert.equal(head({ git_branch: "main" }), "Fix the thing");
});

test("ten real titles: release chats cluster, unrelated chats stay apart", () => {
  const cfg = normalizeAuto({});
  const list = Object.entries(REAL_TITLES).map(([k, v]) => ses(k, "idle", { content_project: "Canopy", ask: v }));
  const r = planBoard(newAutoBoard("c", cfg), list, cfg, {}, { ...opts, titles: REAL_TITLES });
  const cards = r.board.lists.flatMap((l) => l.cards);
  assert.equal(cards.length, 9);
  const rel = cards.find((c) => chatKeysOf(c.text).includes("A:3"));
  assert.deepEqual(chatKeysOf(rel.text).sort(), ["A:3", "A:4"]);
});

test("a board whose only chat moved away is emptied, not left with a stale card", () => {
  const dir = tmp();
  try {
    const ctx = mkCtx(dir), cfg = normalizeAuto({});
    sync({ sessions: { "A:1": ses("A:1", "working", { content_project: "two-pc" }) } }, cfg, ctx);
    assert.equal(cardsOf(dir, "two-pc.md").length, 1);
    sync({ sessions: { "A:1": ses("A:1", "working", { content_project: "Input Sharing" }) } }, cfg, ctx);
    assert.equal(cardsOf(dir, "Input Sharing.md").length, 1);
    assert.equal(cardsOf(dir, "two-pc.md").length, 0);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

const archiveFiles = (dir) => { const a = path.join(dir, A, "Archive"); return fs.existsSync(a) ? fs.readdirSync(a).sort() : []; };
const boardTexts = (dir) => Object.fromEntries(fs.readdirSync(path.join(dir, A)).filter((n) => n.endsWith(".md")).map((n) => [n, fs.readFileSync(path.join(dir, A, n), "utf8")]));

test("a memory file that cannot be written never triggers an archive loop", () => withVault((dir, ctx) => {
  fs.mkdirSync(ctx.memFile);
  const cfg = normalizeAuto({});
  const run = () => syncAutoBoards(realState(), cfg, ctx, { ...opts, titles: REAL_TITLES, now: NOW });
  run();
  const first = boardTexts(dir);
  for (let i = 0; i < 2; i++) { assert.deepEqual(run().archived, []); }
  assert.deepEqual(archiveFiles(dir), []);
  assert.deepEqual(boardTexts(dir), first);
}));

test("a missing or corrupt memory file archives nothing", () => withVault((dir, ctx) => {
  const cfg = normalizeAuto({});
  const run = () => syncAutoBoards(realState(), cfg, ctx, { ...opts, titles: REAL_TITLES, now: NOW });
  run();
  const first = boardTexts(dir);
  fs.rmSync(ctx.memFile);
  assert.deepEqual(run().archived, []);
  fs.writeFileSync(ctx.memFile, "{not json");
  assert.deepEqual(run().archived, []);
  fs.writeFileSync(ctx.memFile, "null");
  assert.deepEqual(run().archived, []);
  assert.deepEqual(archiveFiles(dir), []);
  assert.deepEqual(Object.keys(boardTexts(dir)), Object.keys(first));
}));

test("a legacy board without the v2 stamp is archived exactly once, even when memory is lost", () => withVault((dir, ctx) => {
  const folder = path.join(dir, A);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "Canopy.md"), "---\ntitle: Canopy\ncanopy-auto: project\n---\n\n## Idle\n");
  const cfg = normalizeAuto({});
  const run = () => syncAutoBoards(realState(), cfg, ctx, { ...opts, titles: REAL_TITLES, now: NOW });
  assert.deepEqual(run().archived, [`${A}/Archive/Canopy.md`]);
  fs.rmSync(ctx.memFile);
  assert.deepEqual(run().archived, []);
  assert.deepEqual(archiveFiles(dir), ["Canopy.md"]);
  assert.match(fs.readFileSync(path.join(folder, "Canopy.md"), "utf8"), /canopy-auto-v: 2/);
}));

test("a board the current memory tracks is stamped in place, not archived", () => withVault((dir, ctx) => {
  const folder = path.join(dir, A);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, "Canopy.md"), "---\ntitle: Canopy\ncanopy-auto: project\n---\n\n## Idle\n");
  fs.writeFileSync(ctx.memFile, JSON.stringify({ __version: 2, [`${A}/Canopy.md`]: {} }));
  const r = syncAutoBoards(realState(), normalizeAuto({}), ctx, { ...opts, titles: REAL_TITLES, now: NOW });
  assert.deepEqual(r.archived, []);
  assert.match(fs.readFileSync(path.join(folder, "Canopy.md"), "utf8"), /canopy-auto-v: 2/);
}));

test("an Archive junction pointing outside the vault moves nothing out", () => {
  const d = tmp();
  try {
    const vdir = path.join(d, "vault"), outside = path.join(d, "outside"), folder = path.join(vdir, A);
    fs.mkdirSync(folder, { recursive: true });
    fs.mkdirSync(outside);
    fs.symlinkSync(outside, path.join(folder, "Archive"), "junction");
    const legacy = "---\ntitle: Old\ncanopy-auto: project\n---\n\n## Idle\n";
    fs.writeFileSync(path.join(folder, "Old.md"), legacy);
    const cfgFile = path.join(d, "cfg", "vault.json");
    fs.mkdirSync(path.dirname(cfgFile));
    fs.writeFileSync(cfgFile, JSON.stringify({ path: vdir, autoBoards: { enabled: true } }));
    const vault = createVault({ configFile: cfgFile });
    vault.setAutoSource(() => ({ state: { sessions: {} }, titles: {}, visible: () => true, origin: opts.origin }));
    const r = vault.autoSync();
    assert.deepEqual(r.archived, []);
    assert.deepEqual(fs.readdirSync(outside), []);
    assert.equal(fs.readFileSync(path.join(folder, "Old.md"), "utf8"), legacy);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

const stateOf = (...list) => ({ sessions: Object.fromEntries(list.map((s) => [s.key, s])) });
const mdIn = (dir, folder) => { try { return fs.readdirSync(path.join(dir, folder)).filter((n) => n.endsWith(".md")).sort(); } catch { return []; } };

test("auto boards are off by default", () => {
  assert.equal(DEFAULT_AUTO.enabled, false);
  assert.equal(normalizeAuto({}).enabled, false);
});

test("regrouping replaces the previous auto set instead of adding to it", () => withVault((dir) => {
  const ctx = { resolve: (rel) => path.join(dir, rel), writeAtomic: (abs, text) => { fs.writeFileSync(abs, text); return true; }, invalidate() {}, memFile: path.join(dir, "mem.json") };
  const st = stateOf(ses("A:1", "working"), ses("A:2", "working", { content_project: "other" }));
  syncAutoBoards(st, normalizeAuto({ groupBy: "project" }), ctx, { ...opts, now: NOW });
  assert.deepEqual(mdIn(dir, "Canopy/Boards/Auto"), ["canopy.md", "other.md"]);
  syncAutoBoards(st, normalizeAuto({ groupBy: "single" }), ctx, { ...opts, now: NOW });
  assert.deepEqual(mdIn(dir, "Canopy/Boards/Auto"), ["Canopy Work.md"]);
  syncAutoBoards(st, normalizeAuto({ groupBy: "single", folder: "Elsewhere" }), ctx, { ...opts, now: NOW });
  assert.deepEqual(mdIn(dir, "Canopy/Boards/Auto"), []);
  assert.deepEqual(mdIn(dir, "Elsewhere"), ["Canopy Work.md"]);
}));

test("a deleted auto card stays deleted after a rescan", () => withVault((dir, ctx) => {
  const cfg = normalizeAuto({});
  const st = stateOf(ses("A:1", "working"), ses("A:2", "working", { ask: "other job here" }));
  const run = () => syncAutoBoards(st, cfg, ctx, { ...opts, now: NOW });
  run();
  const file = path.join(dir, "Canopy/Boards/Auto/canopy.md");
  const b = parseBoard(fs.readFileSync(file, "utf8"));
  const l = b.lists.find((x) => x.cards.length);
  l.cards = l.cards.filter((c) => !c.text.includes("A%3A1"));
  fs.writeFileSync(file, serializeBoard(b));
  run(); run();
  const after = parseBoard(fs.readFileSync(file, "utf8"));
  assert.equal(after.lists.flatMap((x) => x.cards).filter((c) => c.text.includes("A%3A1")).length, 0);
  assert.equal(after.lists.flatMap((x) => x.cards).filter((c) => c.text.includes("A%3A2")).length, 1);
}));

test("a deleted auto board file is not written back until a rebuild", () => withVault((dir, ctx) => {
  const cfg = normalizeAuto({});
  const st = stateOf(ses("A:1", "working"));
  const run = (o) => syncAutoBoards(st, cfg, ctx, { ...opts, now: NOW, ...o });
  run();
  const file = path.join(dir, "Canopy/Boards/Auto/canopy.md");
  fs.unlinkSync(file);
  run();
  assert.equal(fs.existsSync(file), false);
  run({ rebuild: true });
  assert.equal(fs.existsSync(file), true);
}));

test("project names that differ only in case or separator share one board", () => withVault((dir, ctx) => {
  const cfg = normalizeAuto({});
  const run = (st) => syncAutoBoards(st, cfg, ctx, { ...opts, now: NOW });
  run(stateOf(ses("A:1", "working", { content_project: "agent-rules" })));
  run(stateOf(ses("A:1", "working", { content_project: "agent-rules" }), ses("A:2", "working", { content_project: "Agent Rules", ask: "another job" })));
  assert.deepEqual(mdIn(dir, "Canopy/Boards/Auto"), ["agent-rules.md"]);
  const both = stateOf(ses("B:1", "working", { content_project: "Agent Rules" }), ses("B:2", "working", { content_project: "agent_rules", ask: "more" }));
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-auto-"));
  try {
    const ctx2 = { ...ctx, resolve: (rel) => path.join(dir2, rel), memFile: path.join(dir2, "mem.json") };
    syncAutoBoards(both, cfg, ctx2, { ...opts, now: NOW });
    assert.equal(mdIn(dir2, "Canopy/Boards/Auto").length, 1);
  } finally { fs.rmSync(dir2, { recursive: true, force: true }); }
}));

test("a chat recorded with no card (board had no lists) is placed once a list exists", () => {
  const cfg = normalizeAuto({});
  const s = ses("A:1", "working");
  const first = planBoard(newAutoBoard("canopy", cfg), [s], cfg, {}, opts);
  const key = Object.keys(first.mem)[0];
  const mem = { [key]: { ...first.mem[key], list: null } };
  const second = planBoard(newAutoBoard("canopy", cfg), [s], cfg, mem, opts);
  assert.equal(where(second.board, "A:1"), "Doing");
});

test("regrouping moves the old auto set to Archive instead of deleting it", () => withVault((dir, ctx) => {
  const st = stateOf(ses("A:1", "working"), ses("A:2", "working", { content_project: "other" }));
  syncAutoBoards(st, normalizeAuto({ groupBy: "project" }), ctx, { ...opts, now: NOW });
  const r = syncAutoBoards(st, normalizeAuto({ groupBy: "single" }), ctx, { ...opts, now: NOW });
  assert.deepEqual(mdIn(dir, A), ["Canopy Work.md"]);
  assert.deepEqual(mdIn(dir, `${A}/Archive`), ["canopy.md", "other.md"]);
  assert.equal(r.archived.length, 2);
}));

test("deleted-board memory does not follow a different linked vault", () => {
  const a = tmp(), b = tmp(), memDir = tmp();
  try {
    const memFile = path.join(memDir, "mem.json");
    const mk = (dir) => ({ ...mkCtx(dir), memFile, root: dir });
    const st = stateOf(ses("A:1", "working"));
    const cfg = normalizeAuto({});
    syncAutoBoards(st, cfg, mk(a), { ...opts, now: NOW });
    syncAutoBoards(st, cfg, mk(b), { ...opts, now: NOW });
    assert.deepEqual(mdIn(b, A), ["canopy.md"]);
  } finally { for (const d of [a, b, memDir]) fs.rmSync(d, { recursive: true, force: true }); }
});

test("auto boards stay off for a new link but on for a vault that already has auto-board memory", () => {
  const run = (withMem) => {
    const d = tmp();
    try {
      const vdir = path.join(d, "vault"), cfgFile = path.join(d, "cfg", "vault.json");
      fs.mkdirSync(vdir); fs.mkdirSync(path.dirname(cfgFile));
      fs.writeFileSync(cfgFile, JSON.stringify({ path: vdir }));
      if (withMem) fs.writeFileSync(path.join(d, "cfg", "auto-boards.json"), JSON.stringify({ __set: { key: "project:Canopy/Boards/Auto", files: [] } }));
      const v = createVault({ configFile: cfgFile });
      v.setAutoSource(() => ({ state: stateOf(ses("A:1", "working", { last_seen: new Date().toISOString() })), titles: {}, visible: () => true, origin: opts.origin }));
      v.autoSync();
      return mdIn(vdir, A);
    } finally { fs.rmSync(d, { recursive: true, force: true }); }
  };
  assert.deepEqual(run(false), []);
  assert.deepEqual(run(true), ["canopy.md"]);
});

test("B060: a note of Josh's with a project's name is left alone and the board gets a free name", () => withVault((dir, ctx) => {
  const note = "# My notes\n\n- [ ] keep this\n";
  fs.mkdirSync(path.join(dir, A), { recursive: true });
  fs.writeFileSync(path.join(dir, A, "canopy.md"), note);
  syncAutoBoards(stateOf(ses("A:1", "working")), normalizeAuto({}), ctx, { ...opts, now: NOW });
  assert.equal(fs.readFileSync(path.join(dir, A, "canopy.md"), "utf8"), note);
  assert.deepEqual(mdIn(dir, A), ["canopy 2.md", "canopy.md"]);
  syncAutoBoards(stateOf(ses("A:1", "working"), ses("A:2", "idle", { ask: "other thing entirely" })), normalizeAuto({}), ctx, { ...opts, now: NOW });
  assert.equal(fs.readFileSync(path.join(dir, A, "canopy.md"), "utf8"), note);
  assert.equal(cardsOf(dir, "canopy 2.md").length, 2);
}));

test("B119: a column renamed or deleted on the board is not added back by the next sync", () => withVault((dir, ctx) => {
  const cfg = normalizeAuto({});
  const run = () => syncAutoBoards(stateOf(ses("A:1", "working")), cfg, ctx, { ...opts, now: NOW });
  run();
  const file = path.join(dir, A, "canopy.md");
  const b = parseBoard(fs.readFileSync(file, "utf8"));
  b.lists = b.lists.filter((l) => l.title !== "Waiting on you").map((l) => (l.title === "Doing" ? { ...l, title: "In progress" } : l));
  fs.writeFileSync(file, serializeBoard(b));
  run();
  assert.deepEqual(parseBoard(fs.readFileSync(file, "utf8")).lists.map((l) => l.title), b.lists.map((l) => l.title));
  const more = normalizeAuto({ columns: [...cfg.columns, { title: "Blocked", statuses: [] }] });
  syncAutoBoards(stateOf(ses("A:1", "working")), more, ctx, { ...opts, now: NOW });
  assert.ok(parseBoard(fs.readFileSync(file, "utf8")).lists.some((l) => l.title === "Blocked"));
}));

test("B120: a chat that leaves a shared card gets its own card, not a stale copy", () => {
  const cfg = normalizeAuto({});
  let r = planBoard(newAutoBoard("c", cfg), onBranch, cfg, {}, opts);
  assert.equal(r.board.lists.flatMap((x) => x.cards).length, 1);
  r = planBoard(r.board, [onBranch[0], { ...onBranch[1], git_branch: "y" }], cfg, r.mem, opts);
  const cards = r.board.lists.flatMap((x) => x.cards).map((c) => chatKeysOf(c.text).sort());
  assert.deepEqual(cards.sort(), [["A:1"], ["A:2"]]);
});

test("B121: a new chat on the branch of a card Josh edited is added to that card", () => {
  const cfg = normalizeAuto({});
  let r = planBoard(newAutoBoard("c", cfg), [onBranch[0]], cfg, {}, opts);
  for (const l of r.board.lists) l.cards = l.cards.map((c) => ({ ...c, text: "mine\n[a](http://localhost:8790/?chat=A%3A1)" }));
  r = planBoard(r.board, onBranch, cfg, r.mem, opts);
  const cards = r.board.lists.flatMap((x) => x.cards);
  assert.equal(cards.length, 1);
  assert.match(cards[0].text, /^mine\n/);
  assert.deepEqual(chatKeysOf(cards[0].text).sort(), ["A:1", "A:2"]);
});

test("B247 B082: C++ and C# get their own boards and titles are quoted in the front matter", () => withVault((dir, ctx) => {
  syncAutoBoards(stateOf(ses("A:1", "working", { content_project: "C++" }), ses("A:2", "working", { content_project: "C#", ask: "other thing" }), ses("A:3", "working", { content_project: "@home", ask: "third one" })), normalizeAuto({}), ctx, { ...opts, now: NOW });
  assert.deepEqual(mdIn(dir, A), ["@home.md", "C++.md", "C-.md"]);
  assert.match(fs.readFileSync(path.join(dir, A, "@home.md"), "utf8"), /^---\ntitle: "@home"\naliases: \["@home"\]\n/);
}));

test("R3: a column added in Settings reaches a board whose write conflicted on the first try", () => withVault((dir, ctx) => {
  const cfg = normalizeAuto({});
  syncAutoBoards(stateOf(ses("A:1", "working")), cfg, ctx, { ...opts, now: NOW });
  const file = path.join(dir, A, "canopy.md");
  const more = normalizeAuto({ columns: [...cfg.columns, { title: "Blocked", statuses: [] }] });
  const busy = { ...ctx, writeAtomic: (abs, text, version) => (abs === file ? false : ctx.writeAtomic(abs, text, version)) };
  const r = syncAutoBoards(stateOf(ses("A:1", "working")), more, busy, { ...opts, now: NOW });
  assert.equal(r.boards[0].conflict, true);
  syncAutoBoards(stateOf(ses("A:1", "working")), more, ctx, { ...opts, now: NOW });
  assert.ok(parseBoard(fs.readFileSync(file, "utf8")).lists.some((l) => l.title === "Blocked"));
}));

test("R7: a note with canopy-auto only in its body is Josh's note, not an auto board", () => withVault((dir, ctx) => {
  const note = "# Setup notes\n\n```yaml\ncanopy-auto: project\n```\n";
  fs.mkdirSync(path.join(dir, A), { recursive: true });
  fs.writeFileSync(path.join(dir, A, "canopy.md"), note);
  syncAutoBoards(stateOf(ses("A:1", "working")), normalizeAuto({}), ctx, { ...opts, now: NOW });
  assert.equal(fs.readFileSync(path.join(dir, A, "canopy.md"), "utf8"), note);
  assert.deepEqual(mdIn(dir, A), ["canopy 2.md", "canopy.md"]);
}));

const mkRun = (id, automationId, status, at, extra = {}) => ({ id, automationId, status, startedAt: at, endedAt: status === "running" ? null : at, sessionId: `s${id}`, ...extra });
const AUTOS = [{ id: "a1", name: "Nightly check" }];

test("automation runs become cards on the owning project's board, newest three kept", () => {
  const runs = [4, 3, 2, 1].map((n) => mkRun(`r${n}`, "a1", "done", `2026-11-02T2${n}:00:00Z`));
  const per = runSessions(runs, AUTOS, (id) => ({ host: "PC", claudeSessionId: id }), () => "canopy", { now: NOW });
  assert.equal(Object.keys(per).length, 3);
  assert.ok(!("live:sr1" in per));
  const cfg = normalizeAuto({});
  const r = planBoard(newAutoBoard("canopy", cfg), Object.values(per), cfg, {}, opts);
  const done = r.board.lists.find((l) => l.title === "Done");
  assert.equal(done.cards.length, 3);
  assert.match(done.cards[0].text, /^Nightly check \d{4}-\d\d-\d\d \d\d:\d\d\n\[.*\]\(http:\/\/localhost:8790\/\?chat=/);
});

test("a failed run stays open and marked, a waiting run goes to the waiting column", () => {
  const runs = [mkRun("f", "a1", "failed", "2026-11-02T21:00:00Z"), mkRun("w", "a1", "waiting", "2026-11-02T20:00:00Z", { endedAt: null })];
  const sess = Object.values(runSessions(runs, AUTOS, () => null, () => "canopy", { now: NOW }));
  const cfg = normalizeAuto({});
  const r = planBoard(newAutoBoard("canopy", cfg), sess, cfg, {}, opts);
  const f = r.board.lists.find((l) => l.cards.some((c) => /\(failed\)/.test(c.text)));
  assert.equal(f.title, "To do");
  assert.equal(r.board.lists.find((l) => l.cards.some((c) => /\(waiting\)/.test(c.text))).title, "Waiting on you");
});

test("a run card is linked, so pull work never starts it", async () => {
  const { pullBoard } = await import("./pullWork.mjs");
  const cfg = normalizeAuto({});
  const sess = Object.values(runSessions([mkRun("r", "a1", "done", "2026-11-02T21:00:00Z")], AUTOS, () => null, () => "canopy", { now: NOW }));
  const b = planBoard(newAutoBoard("canopy", cfg), sess, cfg, {}, opts).board;
  b.lists.find((l) => l.title === "Done").cards.forEach((c) => (c.checked = false));
  b.lists.splice(1, 0, { id: "n", title: "Next", complete: false, cards: b.lists.splice(3, 1)[0].cards, extra: [], extraAt: [] });
  const calls = [];
  pullBoard(b, [], (o) => { calls.push(o); return "x"; }, "http://localhost:8790");
  assert.equal(calls.length, 0);
});
