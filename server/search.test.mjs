import test from "node:test";
import assert from "node:assert/strict";
import { searchEvents } from "./search.mjs";

const base = { host: "h", session_id: "s1", cwd: "/x/proj" };
const ev = (ts, event, extra) => ({ ...base, ts, event, ...extra });

test("multi-term AND, case-insensitive", () => {
  const events = [ev("1", "UserPromptSubmit", { prompt: "Fix the Login bug" }), ev("2", "UserPromptSubmit", { prompt: "login only" })];
  assert.equal(searchEvents(events, "LOGIN bug").total, 1);
  assert.equal(searchEvents(events, "login").total, 2);
});

test("snippet ellipsis and match range", () => {
  const text = "a ".repeat(100) + "needle" + " b".repeat(100);
  const r = searchEvents([ev("1", "AssistantText", { text })], "needle");
  const h = r.chats[0].hits[0];
  assert.ok(h.snippet.startsWith("…") && h.snippet.endsWith("…"));
  assert.equal(h.snippet.slice(...h.match), "needle");
});

test("grouping, perChat cap, title and order", () => {
  const events = [1, 2, 3, 4].map(i => ev(`0${i}`, "AssistantText", { text: "foo " + i }));
  events.push({ ...base, session_id: "s2", ts: "09", event: "AssistantText", text: "foo z" });
  const r = searchEvents(events, "foo", { perChat: 2 });
  assert.equal(r.total, 5);
  assert.equal(r.chats.length, 2);
  assert.equal(r.chats[0].key, "h:s2", "newest chat first");
  assert.equal(r.chats[1].key, "h:s1");
  assert.equal(r.chats[1].count, 4);
  assert.equal(r.chats[1].hits.length, 2);
  assert.equal(r.chats[1].hits[0].ts, "04");
  assert.equal(r.chats[1].title, "proj");
});

test("Stop duplicate of previous AssistantText skipped", () => {
  const events = [ev("1", "AssistantText", { text: "done foo" }), ev("2", "Stop", { last_assistant_message: "done foo " })];
  assert.equal(searchEvents(events, "foo").total, 1);
});

test("prompts starting with < skipped", () => {
  assert.equal(searchEvents([ev("1", "UserPromptSubmit", { prompt: "<system> foo" })], "foo").total, 0);
});

test("empty and 1-char queries", () => {
  const events = [ev("1", "AssistantText", { text: "a b c" })];
  assert.deepEqual(searchEvents(events, "  "), { q: "  ", chats: [], total: 0 });
  assert.equal(searchEvents(events, "a").total, 0);
});

test("repeated text in one chat counts once and snippets drop markdown marks", () => {
  const events = [ev("01", "AssistantText", { text: "| **Obsidian** | link |" }), ev("02", "AssistantText", { text: "| **Obsidian** | link |" })];
  const r = searchEvents(events, "obsidian");
  assert.equal(r.total, 1);
  assert.equal(r.chats[0].hits[0].snippet, "Obsidian link");
  assert.deepEqual(r.chats[0].hits[0].match, [0, 8]);
});

test("Stop that extends a reply from the same turn is skipped; identifiers keep underscores", () => {
  const events = [
    ev("01", "UserPromptSubmit", { prompt: "go" }),
    ev("02", "AssistantText", { text: "Fixed foo_bar in the loader" }),
    ev("03", "Stop", { last_assistant_message: "Fixed foo_bar in the loader. Tests pass." }),
  ];
  const r = searchEvents(events, "foo_bar");
  assert.equal(r.total, 1);
  const h = r.chats[0].hits[0];
  assert.equal(h.snippet.slice(...h.match), "foo_bar");
});

test("a Stop longer than its capped reply still matches words only it holds", () => {
  const capped = "x".repeat(10) + " start";
  const events = [
    ev("01", "UserPromptSubmit", { prompt: "go" }),
    ev("02", "AssistantText", { text: capped }),
    ev("03", "Stop", { last_assistant_message: capped + " tailword" }),
    { host: "h", session_id: "s1", ts: 5, event: "AssistantText", text: "tailword bad ts" },
  ];
  assert.equal(searchEvents(events, "tailword").total, 1);
  assert.equal(searchEvents(events, "start").total, 1);
});

test("a term made of stripped marks still shows in the snippet and match range", () => {
  const events = [ev("1", "UserPromptSubmit", { prompt: "I use c# daily" })];
  const hit = searchEvents(events, "c#").chats[0].hits[0];
  assert.equal(hit.snippet.slice(hit.match[0], hit.match[1]).toLowerCase(), "c");
});

test("the snippet centers on the standalone term, not the same letters inside another word", () => {
  const events = [ev("1", "UserPromptSubmit", { prompt: "cat " + "x".repeat(200) + " c#" })];
  const hit = searchEvents(events, "c#").chats[0].hits[0];
  assert.equal(hit.snippet.slice(hit.match[0], hit.match[1]).toLowerCase(), "c");
  assert.ok(hit.snippet.endsWith("c"));
});
