import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { asksOf, cleanTitle, createTitler, fitTitle, needsTitle } from "./titles.mjs";

const session = (...asks) => ({ trail: asks.map((text) => ({ kind: "ask", text, ts: "", iteration: 0 })) });

test("asksOf skips task notifications and tool trail", () => {
  const s = session("fix codex", "<task-notification>x</task-notification>", "Continuing");
  s.trail.push({ kind: "tool", text: "Bash", ts: "", iteration: 1 });
  assert.deepEqual(asksOf(s), ["fix codex"]);
});

test("needsTitle retitles young chats, then every 5 asks", () => {
  assert.equal(needsTitle(undefined, 0), false);
  assert.equal(needsTitle(undefined, 1), true);
  assert.equal(needsTitle({ title: "t", n: 1 }, 2), true);
  assert.equal(needsTitle({ title: "t", n: 3 }, 4), false);
  assert.equal(needsTitle({ title: "t", n: 3 }, 8), true);
});

test("a chat whose title call failed retries after the wait, even with no new ask", () => {
  assert.equal(needsTitle({ title: "", n: 1 }, 1), true, "an old cache entry with no title retries");
  assert.equal(needsTitle({ title: "", n: 1, retryAt: 2000 }, 1, 1000), false);
  assert.equal(needsTitle({ title: "", n: 1, retryAt: 2000 }, 1, 3000), true);
  assert.equal(needsTitle({ title: "Done", n: 1 }, 1), false);
});

test("titles keep whole words within 36 characters so each fits one list line", () => {
  assert.equal(cleanTitle("Canopy Night Session Lead Lane Iteration"), "Canopy Night Session Lead Lane");
  assert.equal(cleanTitle("Run Canopy Night Session 9 Iteration"), "Run Canopy Night Session 9 Iteration");
  assert.equal(fitTitle("Review the board, then the dashboard"), "Review the board, then the dashboard");
  assert.equal(fitTitle("Review the board and dashboards, then ship"), "Review the board and dashboards");
  assert.equal(fitTitle("Review nightly deploy logs now. Extra words"), "Review nightly deploy logs now");
  assert.equal(fitTitle("A".repeat(40)), "A".repeat(36));
  assert.equal(fitTitle("-".repeat(40)), "-".repeat(36), "a cut that strips to nothing keeps the raw cut");
  assert.equal(needsTitle({ title: "Canopy Night Session Lead Lane Iteration", n: 1 }, 1), true, "a long stored title is written again");
  assert.equal(needsTitle({ title: "Canopy Night Session Lead Lane Iteration", n: 1, retryAt: 2000 }, 1, 1000), false);
});

test("cleanTitle keeps the first line without quotes or period", () => {
  assert.equal(cleanTitle('\n"Fix Codex process startup."\nextra'), "Fix Codex process startup");
});

test("titler writes titles once per change and persists them", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "titles-"));
  const file = path.join(dir, "titles.json");
  const prompts = [];
  const t = createTitler({ file, run: async (p) => { prompts.push(p); return "Canopy sidebar folders"; } });
  const state = { sessions: { a: session("add folders"), b: session() } };
  t.scan(state);
  t.scan(state);
  while (!t.idle()) await new Promise((r) => setTimeout(r, 5));
  assert.equal(prompts.length, 1);
  assert.deepEqual(t.titles(), { a: "Canopy sidebar folders" });
  assert.deepEqual(createTitler({ file, run: async () => "x" }).titles(), { a: "Canopy sidebar folders" });
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a failed title call is saved and tried again after the wait without a new prompt", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "titles-"));
  const file = path.join(dir, "titles.json");
  let calls = 0;
  const t = createTitler({ file, retryMs: 30, run: async () => { if (++calls === 1) throw new Error("title timeout"); return "Folder support"; } });
  const state = { sessions: { a: session("add folders") } };
  t.scan(state);
  while (!t.idle()) await new Promise((r) => setTimeout(r, 5));
  t.scan(state);
  assert.equal(calls, 1, "no retry before the wait");
  assert.ok(JSON.parse(fs.readFileSync(file, "utf8")).a.retryAt, "the retry time survives a restart");
  await new Promise((r) => setTimeout(r, 150));
  while (!t.idle()) await new Promise((r) => setTimeout(r, 5));
  assert.equal(calls, 2);
  assert.deepEqual(t.titles(), { a: "Folder support" });
  fs.rmSync(dir, { recursive: true, force: true });
});
