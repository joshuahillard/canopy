import test from "node:test";
import assert from "node:assert/strict";
import { pullBoard } from "./pullWork.mjs";

const O = "http://localhost:8790";
const list = (title, cards = [], complete = false) => ({ id: title, title, complete, cards: cards.map((text, i) => ({ id: `${title}${i}`, text, checked: false })), extra: [], extraAt: [] });
const board = (lists, canopy) => ({ frontmatter: "canopy-auto: project", lists, settings: canopy ? JSON.stringify({ canopy }) : null });
const starter = () => { const calls = []; const fn = (o) => { calls.push(o); return `s${calls.length}`; }; fn.calls = calls; return fn; };

test("a card in Next starts a chat and moves to Doing with its link", () => {
  const b = board([list("To do"), list("Next", ["Fix the login bug\nsee the notes"]), list("Doing"), list("Done", [], true)]);
  const start = starter();
  assert.equal(pullBoard(b, [], start, O), true);
  assert.deepEqual(start.calls, [{ prompt: "Fix the login bug\nsee the notes", title: "Fix the login bug" }]);
  assert.equal(b.lists[1].cards.length, 0);
  assert.match(b.lists[2].cards[0].text, /\[Fix the login bug\]\(http:\/\/localhost:8790\/\?chat=live%3As1\)$/);
});

test("the working limit counts running chats on the board and defaults to 2", () => {
  const running = { id: "r1", host: "MAC", claudeSessionId: null, status: "running", busy: true, pending: [] };
  const b = board([list("Next", ["a", "b", "c"]), list("Doing", [`x\n[x](${O}/?chat=live%3Ar1)`])]);
  const start = starter();
  pullBoard(b, [running], start, O);
  assert.equal(start.calls.length, 1);
  assert.deepEqual(b.lists[0].cards.map((c) => c.text), ["b", "c"]);
});

test("a set limit, roles and the off switch come from board settings", () => {
  const b = board([list("Queue", ["a", "b", "c"]), list("Build")], { nextUp: ["Queue"], active: ["Build"], wip: { Build: 3 } });
  const start = starter();
  pullBoard(b, [], start, O);
  assert.equal(start.calls.length, 3);
  const off = board([list("Next", ["a"]), list("Doing")], { pull: false });
  assert.equal(pullBoard(off, [], starter(), O), false);
});

test("cards with a chat link or a check stay put; a failed start leaves the card", () => {
  const b = board([list("Next", [`linked\n[c](${O}/?chat=MAC%3Aabc)`, "fails"]), list("Doing")]);
  b.lists[0].cards.push({ id: "n2", text: "done already", checked: true });
  const changed = pullBoard(b, [], () => { throw new Error("no folder"); }, O);
  assert.equal(changed, false);
  assert.equal(b.lists[0].cards.length, 3);
});

test("a board with no Next column gets one before its working column", () => {
  const b = board([list("To do"), list("Doing"), list("Done", [], true)]);
  assert.equal(pullBoard(b, [], starter(), O), true);
  assert.deepEqual(b.lists.map((l) => l.title), ["To do", "Next", "Doing", "Done"]);
});

test("a started Claude chat's link switches to its hook key once the session id is known", () => {
  const s = { id: "s1", host: "MAC", claudeSessionId: "abc", model: null, status: "running", busy: true, pending: [] };
  const b = board([list("Next"), list("Doing", [`t\n[t](${O}/?chat=live%3As1)`])]);
  assert.equal(pullBoard(b, [s], starter(), O), true);
  assert.match(b.lists[1].cards[0].text, /\?chat=MAC%3Aabc\)$/);
});

test("the vault's auto sync starts a Next card once and writes the board", async () => {
  const fs = await import("node:fs"), path = await import("node:path"), os = await import("node:os");
  const { createVault } = await import("./vault.mjs");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "pull-"));
  try {
    const vdir = path.join(d, "vault"), folder = path.join(vdir, "Canopy/Boards/Auto"), cfgFile = path.join(d, "cfg", "vault.json");
    fs.mkdirSync(folder, { recursive: true }); fs.mkdirSync(path.dirname(cfgFile));
    fs.writeFileSync(cfgFile, JSON.stringify({ path: vdir, autoBoards: { enabled: true } }));
    fs.writeFileSync(path.join(folder, "Canopy.md"), "---\ntitle: Canopy\ncanopy-auto: project\ncanopy-auto-v: 2\n---\n\n## To do\n\n## Next\n\n- [ ] Write the release notes\n\n## Doing\n\n## Done\n\n**Complete**\n");
    const calls = [];
    const pull = { sessions: () => [], start: (project, o) => { calls.push([project, o.prompt]); return "s1"; } };
    const v = createVault({ configFile: cfgFile });
    v.setAutoSource(() => ({ state: { sessions: {} }, titles: {}, visible: () => true, origin: O, pull }));
    v.autoSync();
    v.autoSync();
    assert.deepEqual(calls, [["Canopy", "Write the release notes"]]);
    const md = fs.readFileSync(path.join(folder, "Canopy.md"), "utf8");
    assert.match(md, /## Doing\n\n- \[ \] Write the release notes\n\s*\[Write the release notes\]\(http:\/\/localhost:8790\/\?chat=live%3As1\)/);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test("a board that cannot be read is skipped and the rest still pull", async () => {
  const fs = await import("node:fs"), path = await import("node:path"), os = await import("node:os");
  const { createVault } = await import("./vault.mjs");
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "pull-"));
  try {
    const vdir = path.join(d, "vault"), folder = path.join(vdir, "Canopy/Boards/Auto"), cfgFile = path.join(d, "cfg", "vault.json");
    fs.mkdirSync(folder, { recursive: true }); fs.mkdirSync(path.dirname(cfgFile));
    fs.writeFileSync(cfgFile, JSON.stringify({ path: vdir, autoBoards: { enabled: true } }));
    fs.writeFileSync(path.join(folder, "A.md"), "x");
    fs.chmodSync(path.join(folder, "A.md"), 0o000);
    fs.writeFileSync(path.join(folder, "B.md"), "---\ncanopy-auto: project\ncanopy-auto-v: 2\n---\n\n## Next\n\n- [ ] go\n\n## Doing\n");
    const calls = [];
    const v = createVault({ configFile: cfgFile });
    v.setAutoSource(() => ({ state: { sessions: {} }, titles: {}, visible: () => true, origin: O, pull: { sessions: () => [], start: (p) => { calls.push(p); return "s1"; } } }));
    v.autoSync();
    assert.deepEqual(calls, ["B"]);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test("pullBoard creates the Next list once when nextUp names a missing list", () => {
  const b = board([list("To do"), list("Doing")], { nextUp: ["Gone"] });
  pullBoard(b, [], starter(), O);
  pullBoard(b, [], starter(), O);
  assert.deepEqual(b.lists.map((l) => l.title), ["To do", "Next", "Doing"]);
});

test("a blank Next card stays put while the next valid card starts", () => {
  const b = board([list("Next", ["   \n ", "Real work"]), list("Doing")]);
  const start = (o) => { if (!o.prompt) throw new Error("empty prompt"); return "s1"; };
  assert.equal(pullBoard(b, [], start, O), true);
  assert.deepEqual(b.lists[0].cards.map((c) => c.text), ["   \n "]);
  assert.match(b.lists[1].cards[0].text, /^Real work\n/);
});
