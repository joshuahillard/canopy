import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setField } from "../web/src/board/fields.ts";
import { parseBoard, serializeBoard, isKanban, plainCardText, boardRoute, sha1 } from "./board.mjs";

const strip = (b) => ({ ...b, lists: b.lists.map(({ id, ...l }) => ({ ...l, cards: l.cards.map(({ id, ...c }) => c) })) });

const EXAMPLE = "﻿" + [
  "---",
  "title: Home Setup Board",
  "aliases: [Home Setup Board]",
  "tags: [life, home-setup, board]",
  "kanban-plugin: basic",
  "---",
  "",
  "## To document",
  "",
  "- [ ] Vesktop minimize behavior · [[Home Setup#Notes to recover|Source needed]]",
  "",
  "",
  "## In progress",
  "",
  "",
  "",
  "## Documented",
  "",
  "**Complete**",
  "- [x] [[Obsidian Knowledge Base Setup]]",
  "",
  "",
  "%% kanban:settings",
  "```",
  '{"kanban-plugin":"basic","list-collapse":[false,false,false],"new-card-insertion-method":"append"}',
  "```",
  "%%",
  "",
].join("\r\n");

test("CRLF + BOM example round trips exactly", () => {
  const b = parseBoard(EXAMPLE);
  assert.equal(b.bom, true);
  assert.equal(b.eol, "\r\n");
  assert.equal(isKanban(EXAMPLE), true);
  assert.deepEqual(b.lists.map((l) => [l.title, l.complete, l.cards.length]), [["To document", false, 1], ["In progress", false, 0], ["Documented", true, 1]]);
  assert.equal(b.lists[2].cards[0].checked, true);
  assert.equal(serializeBoard(b), EXAMPLE);
});

test("multi-line cards de-indent and re-indent", () => {
  const src = "---\nkanban-plugin: basic\n---\n\n## A\n\n- [ ] first line\n    second line\n    third\n- [ ] next\n\n";
  const b = parseBoard(src);
  assert.equal(b.lists[0].cards[0].text, "first line\nsecond line\nthird");
  assert.equal(b.lists[0].cards.length, 2);
  assert.deepEqual(strip(parseBoard(serializeBoard(b))), strip(b));
  assert.match(serializeBoard(b), /- \[ \] first line\n {4}second line\n {4}third\n/);
});

test("archive block is kept verbatim", () => {
  const archive = "***\n\n## Archive\n\n- [x] old card\n- [x] older";
  const src = `---\nkanban-plugin: basic\n---\n\n## A\n\n- [ ] x\n\n\n${archive}\n\n%% kanban:settings\n\`\`\`\n{"kanban-plugin":"basic"}\n\`\`\`\n%%\n`;
  const b = parseBoard(src);
  assert.equal(b.archive, archive);
  assert.equal(b.lists.length, 1);
  assert.equal(serializeBoard(b), src);
});

test("empty lists survive", () => {
  const src = "---\nkanban-plugin: basic\n---\n\n## A\n\n\n\n## B\n\n\n";
  const b = parseBoard(src);
  assert.deepEqual(b.lists.map((l) => l.cards.length), [0, 0]);
  assert.equal(serializeBoard(b), src);
});

test("list-collapse resizes to list count", () => {
  const b = parseBoard(EXAMPLE);
  b.lists.push({ id: "n", title: "New", complete: false, cards: [] });
  const again = parseBoard(serializeBoard(b));
  assert.deepEqual(JSON.parse(again.settings)["list-collapse"], [false, false, false, false]);
  b.lists.splice(0, 3);
  assert.deepEqual(JSON.parse(parseBoard(serializeBoard(b)).settings)["list-collapse"], [false]);
});

test("isKanban rejects plain notes", () => {
  assert.equal(isKanban("---\ntitle: x\n---\nbody"), false);
  assert.equal(isKanban("no frontmatter"), false);
});

test("blank lines inside a card survive a round trip", () => {
  const b = { frontmatter: "kanban-plugin: basic", lists: [{ title: "A", complete: false, cards: [{ text: "first\n\nsecond", checked: false }] }], archive: null, settings: null, eol: "\n", bom: false };
  const back = parseBoard(serializeBoard(b));
  assert.equal(back.lists[0].cards[0].text, "first\n\nsecond");
  assert.equal(back.lists[0].cards.length, 1);
});

test("indented Complete inside a card is card text", () => {
  const b = parseBoard("---\nkanban-plugin: basic\n---\n\n## A\n\n- [ ] x\n    **Complete**\n\n");
  assert.equal(b.lists[0].complete, false);
  assert.equal(b.lists[0].cards[0].text, "x\n**Complete**");
});

test("unrecognized lines are kept", () => {
  const src = "---\nkanban-plugin: basic\n---\n\nIntro prose\n\n## A\n\n- [ ] x\n\nSome prose\n\n## B\n\n- [ ] y\n\n";
  const out = serializeBoard(parseBoard(src));
  assert.match(out, /Intro prose/);
  assert.match(out, /Some prose/);
  assert.deepEqual(strip(parseBoard(out)), strip(parseBoard(src)));
});

test("a heading or task inside a code fence is not a list or a card", () => {
  const fenced = ["```md", "## Not a list", "", "- [ ] not a card", "```"];
  const src = ["---", "kanban-plugin: basic", "---", "", "## A", "", "- [ ] one", "", ...fenced, "", "## B", "", "- [ ] two", "", "", "~~~~", "## Still code", "~~~", "~~~~", ""].join("\n");
  const b = parseBoard(src);
  assert.deepEqual(b.lists.map((l) => l.title), ["A", "B"]);
  assert.deepEqual(b.lists.map((l) => l.cards.map((c) => c.text)), [["one"], ["two"]]);
  assert.deepEqual(b.lists[0].extra, fenced);
  assert.deepEqual(b.lists[1].extra, ["~~~~", "## Still code", "~~~", "~~~~"]);
  const out = serializeBoard(b);
  assert.ok(out.includes(fenced.join("\n")));
  assert.deepEqual(strip(parseBoard(out)), strip(b));
});

test("an archive rule or settings block inside a code fence does not cut the board", () => {
  const fenced = ["~~~md", "***", "", "## Archive", "", "%% kanban:settings", "```", "{}", "```", "%%", "~~~"];
  const src = ["---", "kanban-plugin: basic", "---", "", "## A", "", "- [ ] one", "", ...fenced, "", "## B", "", "- [ ] two", "", ""].join("\n");
  const b = parseBoard(src);
  assert.deepEqual(b.lists.map((l) => l.title), ["A", "B"]);
  assert.equal(b.archive, null);
  assert.equal(b.settings, null);
  assert.deepEqual(b.lists[0].extra, fenced);
  assert.deepEqual(strip(parseBoard(serializeBoard(b))), strip(b));
});

test("an inline triple-backtick span does not open a fence", () => {
  const src = ["---", "kanban-plugin: basic", "---", "", "## A", "", "```x``` note", "", "## B", "", "- [ ] two", ""].join("\n");
  assert.deepEqual(parseBoard(src).lists.map((l) => [l.title, l.cards.length]), [["A", 0], ["B", 1]]);
});

test("a settings block without its code fences stays in the file after a save", () => {
  const text = ["---", "kanban-plugin: basic", "---", "", "## A", "", "- [ ] one", "", "%% kanban:settings", "{\"kanban-plugin\":\"basic\"}", "%%", ""].join("\n");
  const out = serializeBoard(parseBoard(text));
  assert.ok(out.includes("%% kanban:settings"));
  assert.ok(out.includes("{\"kanban-plugin\":\"basic\"}"));
  assert.equal(parseBoard(out).lists[0].cards.length, 1);
});

test("plainCardText shows links by label and drops tags and dates", () => {
  assert.equal(plainCardText("Fix [[Notes/Setup|setup]] and [chat](http://x/?chat=k) #home @{2026-11-02} @@{09:00}"), "Fix setup and chat");
  assert.equal(plainCardText("[[Obsidian Knowledge Base Setup]]"), "Obsidian Knowledge Base Setup");
});

test("GET /api/boards/search matches every term on main-list cards only", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "board-search-"));
  try {
    const write = (name, text) => { fs.writeFileSync(path.join(dir, name), text); return { path: name, abs: path.join(dir, name), mtime: 0 }; };
    const files = [
      write("a.md", "---\ntitle: Alpha\nkanban-plugin: basic\n---\n\n## Todo\n\n- [ ] Fix printer #home\n    driver notes\n- [ ] Buy printer ink @{2026-11-02}\n\n## Done\n\n- [x] [[Printer|Old printer]] fixed\n\n\n***\n\n## Archive\n\n- [x] printer archived\n"),
      write("b.md", "---\nkanban-plugin: basic\n---\n\n## Later\n\n- [ ] printer driver\n"),
      write("note.md", "printer driver in a plain note\n"),
    ];
    const ctx = { json: (res, status, body) => ({ status, body }), allMarkdown: () => files };
    const get = (q) => boardRoute({ method: "GET" }, null, new URL("http://x/api/boards/search?" + q), ctx);
    const r = await get("q=PRINTER%20driver");
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.results, [
      { path: "a.md", board: "Alpha", list: "Todo", listIndex: 0, cardIndex: 0, text: "Fix printer #home\ndriver notes", title: "Fix printer", snippet: "Fix printer driver notes" },
      { path: "b.md", board: "b", list: "Later", listIndex: 0, cardIndex: 0, text: "printer driver", title: "printer driver", snippet: "printer driver" },
    ]);
    // A changed file (new mtime) is read again; an unchanged one comes from the parse cache.
    fs.writeFileSync(files[1].abs, "---\nkanban-plugin: basic\n---\n\n## Later\n\n- [ ] scanner driver\n");
    assert.deepEqual((await get("q=scanner")).body.results, []);
    files[1].mtime = 1;
    assert.deepEqual((await get("q=scanner")).body.results.map((x) => x.title), ["scanner driver"]);
    fs.writeFileSync(files[1].abs, "---\nkanban-plugin: basic\n---\n\n## Later\n\n- [ ] printer driver\n");
    files[1].mtime = 2;
    assert.deepEqual((await get("q=printer")).body.results.map((x) => [x.path, x.listIndex, x.cardIndex, x.title]), [
      ["a.md", 0, 0, "Fix printer"], ["a.md", 0, 1, "Buy printer ink"], ["a.md", 1, 0, "Old printer fixed"], ["b.md", 0, 0, "printer driver"],
    ]);
    assert.equal((await get("q=printer&limit=2")).body.results.length, 2);
    assert.deepEqual((await get("q=p")).body.results, []);
    assert.deepEqual((await get("q=archived")).body.results, []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("prose between cards stays between the same cards after a save", () => {
  const src = ["---", "kanban-plugin: basic", "---", "", "## A", "", "Lead note", "", "- [ ] one", "", "```", "", "between", "```", "", "- [ ] two", "", "Tail note", "", "", "## B", "", "**Complete**", "Done note", "", "- [x] three", "", ""].join("\n");
  const b = parseBoard(src);
  assert.deepEqual(b.lists[0].extraAt, [0, 1, 1, 1, 1, null]);
  assert.deepEqual(b.lists[1].extraAt, [0]);
  assert.equal(serializeBoard(b), src);
  b.lists[0].cards.push({ id: "n", text: "new", checked: false });
  const out = serializeBoard(b).split("\n");
  assert.ok(out.indexOf("- [ ] new") < out.indexOf("Tail note"));
  assert.ok(out.indexOf("- [ ] one") < out.indexOf("between") && out.indexOf("between") < out.indexOf("- [ ] two"));
});

test("a prose slot with no card left or a bad value writes the line at the end of its list", () => {
  const board = parseBoard(["---", "kanban-plugin: basic", "---", "", "## A", "", "- [ ] one", "", "keep me", "", "- [ ] two", "", ""].join("\n"));
  board.lists[0].cards.splice(1, 1);
  assert.match(serializeBoard(board), /- \[ \] one\n\nkeep me\n/);
  for (const at of ["1", -1, 1.5, {}]) {
    board.lists[0].extraAt = [at];
    assert.deepEqual(parseBoard(serializeBoard(board)).lists[0].extra, ["keep me"]);
  }
  delete board.lists[0].extraAt;
  assert.deepEqual(parseBoard(serializeBoard(board)).lists[0].extra, ["keep me"]);
});

test("a prose **Complete** line moved above the first card stays prose and the list stays open", () => {
  const b = parseBoard(["---", "kanban-plugin: basic", "---", "", "## A", "", "- [ ] one", "", "**Complete**", "", "- [ ] two", "", ""].join("\n"));
  assert.equal(b.lists[0].complete, false);
  assert.deepEqual(b.lists[0].extra, ["**Complete**"]);
  b.lists[0].extraAt = [0];
  const again = parseBoard(serializeBoard(b));
  assert.equal(again.lists[0].complete, false);
  assert.deepEqual(again.lists[0].extra, ["**Complete**"]);
  assert.deepEqual(again.lists[0].cards.map((c) => c.text), ["one", "two"]);
});

test("a fenced **Complete** line above the first card stays inside its fence", () => {
  const src = ["---", "kanban-plugin: basic", "---", "", "## A", "", "```", "**Complete**", "```", "", "- [ ] one", "", ""].join("\n");
  const b = parseBoard(src);
  assert.equal(b.lists[0].complete, false);
  assert.equal(serializeBoard(b), src);
});

test("a CRLF board with field lines, unknown key, date, tags, archive and canopy settings round trips byte for byte", () => {
  const src = [
    "---", "kanban-plugin: basic", "---", "",
    "## Intake", "",
    "- [ ] Juniper Labs onboarding #launch @{2026-11-10}",
    "    owner:: Ada Park",
    "    client:: Juniper Labs",
    "    size:: 3",
    "    blocked:: no",
    "    legacy-id:: JL-42",
    "    Call notes: ask about the SSO rollout",
    "- [ ] Plain card #ops", "", "",
    "## Doing", "",
    "- [ ] Report for Ada Park",
    "    priority:: High",
    "    acceptance:: report sent", "", "",
    "***", "", "## Archive", "", "- [x] Old Juniper Labs task", "",
    "%% kanban:settings", "```",
    '{"kanban-plugin":"basic","list-collapse":[false,false],"canopy":{"me":"Ada Park","wip":{"Doing":2}}}',
    "```", "%%", "",
  ].join("\r\n");
  const b = parseBoard(src);
  assert.equal(b.eol, "\r\n");
  assert.equal(b.lists[0].cards[0].text, "Juniper Labs onboarding #launch @{2026-11-10}\nowner:: Ada Park\nclient:: Juniper Labs\nsize:: 3\nblocked:: no\nlegacy-id:: JL-42\nCall notes: ask about the SSO rollout");
  assert.equal(JSON.parse(b.settings).canopy.me, "Ada Park");
  assert.equal(serializeBoard(b), src);

  const card = b.lists[0].cards[0];
  card.text = setField(card.text, "owner", "Sam Lee");
  const out = serializeBoard(b);
  assert.equal(out, src.replace("owner:: Ada Park", "owner:: Sam Lee"));
  const again = parseBoard(out);
  assert.deepEqual(strip({ ...again, lists: again.lists.map((l, i) => i ? l : { ...l, cards: l.cards.slice(1) }) }).lists[0].cards, strip(parseBoard(src)).lists[0].cards.slice(1));
  assert.equal(again.lists[0].cards[0].text.includes("legacy-id:: JL-42"), true);
  assert.equal(again.archive, b.archive);
  assert.equal(again.settings, b.settings);
});

test("DELETE /api/boards/file removes a board file and refuses a plain note", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "board-delete-"));
  try {
    fs.writeFileSync(path.join(dir, "a.md"), "---\nkanban-plugin: basic\n---\n\n## Todo\n\n- [ ] x\n");
    fs.writeFileSync(path.join(dir, "note.md"), "plain note\n");
    let invalidated = 0;
    const ctx = { json: (res, status, body) => ({ status, body }), resolve: (rel) => path.join(dir, rel), invalidate: () => invalidated++ };
    const del = (rel) => boardRoute({ method: "DELETE" }, null, new URL(`http://x/api/boards/file?path=${encodeURIComponent(rel)}`), ctx);
    assert.equal((await del("note.md")).status, 400);
    assert.equal(fs.existsSync(path.join(dir, "note.md")), true);
    assert.equal((await del("a.md")).status, 200);
    assert.equal(fs.existsSync(path.join(dir, "a.md")), false);
    assert.equal(invalidated, 1);
    assert.equal((await del("a.md")).status, 404);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

const SETTINGS = ["%% kanban:settings", "```", "{\"kanban-plugin\":\"basic\"}", "```", "%%"];

test("PUT /api/boards/file refuses to overwrite a plain note", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "board-put-"));
  try {
    const abs = path.join(dir, "note.md"), text = "A plain note worth keeping.\n";
    fs.writeFileSync(abs, text);
    const ctx = {
      json: (res, status, body) => ({ status, body }), resolve: () => abs,
      readBody: async () => ({ version: sha1(Buffer.from(text)), board: parseBoard("## Todo\n- [ ] overwrite") }),
      writeAtomic: (file, content) => { fs.writeFileSync(file, content); return true; }, invalidate() {},
    };
    const r = await boardRoute({ method: "PUT" }, null, new URL("http://x/api/boards/file?path=note.md"), ctx);
    assert.equal(r.status, 400);
    assert.equal(fs.readFileSync(abs, "utf8"), text);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a malformed settings marker never consumes a later column and code fence", () => {
  const src = ["---", "kanban-plugin: basic", "---", "", "## Todo", "- [ ] keep", "", "%% kanban:settings", "unfinished prose", "", "## Important", "- [ ] real task", "", "```js", "const x=1;", "```"].join("\n");
  const b = parseBoard(src);
  assert.equal(b.settings, null);
  assert.deepEqual(b.lists.map((l) => [l.title, ...l.cards.map((c) => c.text)]), [["Todo", "keep"], ["Important", "real task"]]);
  assert.match(serializeBoard(b), /unfinished prose/);
  assert.match(serializeBoard(b), /const x=1;/);
});

test("settings fences indented by one to three spaces preserve collapse settings", () => {
  for (const indent of [" ", "  ", "   "]) {
    const src = ["---", "kanban-plugin: basic", "---", "", "## Todo", "", "- [ ] keep", "", "%% kanban:settings", `${indent}\`\`\`json`, '{"list-collapse":[true]}', `${indent}\`\`\``, "%%", ""].join("\n");
    const b = parseBoard(src);
    assert.deepEqual(JSON.parse(b.settings), { "list-collapse": [true] });
    const again = parseBoard(serializeBoard(b));
    assert.deepEqual(JSON.parse(again.settings), { "list-collapse": [true] });
    assert.equal(again.lists[0].cards[0].text, "keep");
  }
});

test("B002: text after the settings block survives a save", () => {
  const src = ["---", "kanban-plugin: basic", "---", "", "## A", "", "- [ ] one", "", "", ...SETTINGS, "", "Some footer note", ""].join("\n");
  const out = serializeBoard(parseBoard(src));
  assert.ok(out.includes("Some footer note"));
  assert.equal(out, src);
  assert.equal(serializeBoard(parseBoard(out)), out);
});

test("B017: an indented settings or archive marker inside a card is card text", () => {
  const src = ["---", "kanban-plugin: basic", "---", "", "## A", "", "- [ ] one", "    %% kanban:settings", "    ```", "    {\"x\":1}", "    ```", "    %%", "", "", "## B", "", "- [ ] two", "", "", ...SETTINGS, ""].join("\n");
  const b = parseBoard(src);
  assert.deepEqual(b.lists.map((l) => [l.title, l.cards.length]), [["A", 1], ["B", 1]]);
  assert.equal(b.settings, "{\"kanban-plugin\":\"basic\"}");
  assert.deepEqual(parseBoard(serializeBoard(b)).lists.map((l) => l.title), ["A", "B"]);
});

test("B081: blank lines between prose paragraphs survive a save", () => {
  const src = ["---", "kanban-plugin: basic", "---", "", "Intro one.", "", "Intro two.", "", "## A", "", "- [ ] one", "", "Para one.", "", "Para two.", "", "", ...SETTINGS, ""].join("\n");
  const out = serializeBoard(parseBoard(src));
  assert.ok(out.includes("Intro one.\n\nIntro two."));
  assert.ok(out.includes("Para one.\n\nPara two."));
  assert.equal(serializeBoard(parseBoard(out)), out);
});

test("B220: a fence indented by up to three spaces hides headings and tasks", () => {
  const src = ["---", "kanban-plugin: basic", "---", "", "## A", "", "- [ ] one", "", "  ~~~text", "## code sample, not a lane", "- [ ] not a card", "  ~~~", "", ""].join("\n");
  const b = parseBoard(src);
  assert.deepEqual(b.lists.map((l) => [l.title, l.cards.length]), [["A", 1]]);
});

test("B082: a new board's title is quoted in the front matter", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "board-title-"));
  try {
    const ctx = {
      json: (res, status, body) => ({ status, body }), boardsFolder: "Boards", resolve: (rel) => path.join(dir, rel), invalidate: () => {},
      readBody: async () => ({ title: "@home" }), writeAtomic: (abs, text) => fs.writeFileSync(abs, text),
    };
    const r = await boardRoute({ method: "POST" }, null, new URL("http://x/api/boards"), ctx);
    assert.equal(r.status, 201);
    const text = fs.readFileSync(path.join(dir, "Boards", "@home.md"), "utf8");
    assert.match(text, /^---\ntitle: "@home"\naliases: \["@home"\]\nkanban-plugin: basic\n---/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("R2: a fence indented under a card stays in the card with the text after it", () => {
  const src = ["---", "kanban-plugin: basic", "---", "", "## A", "", "- [ ] one", "  ```js", "  ## not a lane", "  ```", "  after", "", "- [ ] two", "", "", ...SETTINGS, ""].join("\n");
  const b = parseBoard(src);
  assert.deepEqual(b.lists.map((l) => [l.title, l.cards.length, l.extra.length]), [["A", 2, 0]]);
  assert.equal(b.lists[0].cards[0].text, "one\n```js\n## not a lane\n```\nafter");
  b.lists[0].cards.reverse();
  const moved = parseBoard(serializeBoard(b));
  assert.deepEqual(moved.lists[0].cards.map((c) => c.text), ["two", "one\n```js\n## not a lane\n```\nafter"]);
  assert.deepEqual(moved.lists[0].extra, []);
});
