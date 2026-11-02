import test from "node:test";
import assert from "node:assert/strict";
import { parseBoard, serializeBoard, isKanban } from "./board.mjs";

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

test("a settings block without its code fences stays in the file after a save", () => {
  const text = ["---", "kanban-plugin: basic", "---", "", "## A", "", "- [ ] one", "", "%% kanban:settings", "{\"kanban-plugin\":\"basic\"}", "%%", ""].join("\n");
  const out = serializeBoard(parseBoard(text));
  assert.ok(out.includes("%% kanban:settings"));
  assert.ok(out.includes("{\"kanban-plugin\":\"basic\"}"));
  assert.equal(parseBoard(out).lists[0].cards.length, 1);
});
