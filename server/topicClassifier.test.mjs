import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createTopicClassifier } from "./topicClassifier.mjs";

const setup = (reply) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "topic-"));
  const calls = [];
  let t = 1000;
  const c = createTopicClassifier({ file: path.join(dir, "c.json"), now: () => t, run: async (p) => { calls.push(p); return reply; } });
  const wait = async () => { while (!c.idle()) await new Promise((r) => setTimeout(r, 5)); };
  return { c, calls, wait, dir, tick: (ms) => { t += ms; } };
};
const item = { key: "a", title: "T", ask: "do it" };

test("queue writes results that get returns, cache hit makes no call", async () => {
  const s = setup('x [{"id":0,"project":"Canopy","feature":"Board","drop":false}]');
  assert.equal(s.c.get("a", "T", "do it"), null);
  s.c.queue([item], ["Canopy"]);
  await s.wait();
  assert.deepEqual(s.c.get("a", "T", "do it"), { project: "Canopy", feature: "Board", drop: false });
  s.c.queue([item], ["Canopy"]);
  await s.wait();
  assert.equal(s.calls.length, 1);
  fs.rmSync(s.dir, { recursive: true, force: true });
});

test("unknown project becomes Other", async () => {
  const s = setup('[{"id":0,"project":"Nope","feature":"X","drop":true}]');
  s.c.queue([item], ["Canopy"]);
  await s.wait();
  assert.equal(s.c.get("a", "T", "do it").project, "Other");
  fs.rmSync(s.dir, { recursive: true, force: true });
});

test("bad reply retries only after 10 minutes", async () => {
  const s = setup("nonsense");
  s.c.queue([item], ["Canopy"]);
  await s.wait();
  s.c.queue([item], ["Canopy"]);
  await s.wait();
  assert.equal(s.calls.length, 1);
  assert.equal(s.c.get("a", "T", "do it"), null);
  s.tick(10 * 60_000 + 1);
  s.c.queue([item], ["Canopy"]);
  await s.wait();
  assert.equal(s.calls.length, 2);
  fs.rmSync(s.dir, { recursive: true, force: true });
});

test("a new message in a chat makes no new call, and a chat keeps one cache entry", async () => {
  const s = setup('[{"id":0,"project":"Canopy","feature":"Board","drop":false}]');
  s.c.queue([item], ["Canopy"]);
  await s.wait();
  s.c.queue([{ ...item, ask: "and now this" }], ["Canopy"]);
  await s.wait();
  assert.equal(s.calls.length, 1);
  assert.equal(s.c.get("a", "T", "and now this").project, "Canopy");
  s.c.queue([{ ...item, title: "Board fix" }], ["Canopy"]);
  await s.wait();
  const keys = Object.keys(JSON.parse(fs.readFileSync(path.join(s.dir, "c.json"), "utf8")));
  assert.equal(keys.filter((k) => k.startsWith("a|")).length, 1);
  fs.rmSync(s.dir, { recursive: true, force: true });
});

test("a running worker classifies later items against the newest known list", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "topic-"));
  const prompts = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  const run = async (p) => {
    prompts.push(p);
    if (prompts.length === 1) await gate;
    return '[{"id":0,"project":"New","feature":"F","drop":false}]';
  };
  const c = createTopicClassifier({ file: path.join(dir, "c.json"), run });
  c.queue([{ key: "a", title: "A", ask: "" }], ["Old"]);
  c.queue([{ key: "b", title: "B", ask: "" }], ["Old", "New"]);
  release();
  while (!c.idle()) await new Promise((r) => setTimeout(r, 5));
  assert.equal(c.get("b", "B")?.project, "New");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("a batch validates against the list it was offered, not one queued during its run", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "topic-"));
  let release;
  const gate = new Promise((r) => { release = r; });
  const c = createTopicClassifier({ file: path.join(dir, "c.json"), run: async () => { await gate; return '[{"id":0,"project":"Old","feature":"X","drop":false}]'; } });
  c.queue([item], ["Old"]);
  c.queue([{ key: "b", title: "B", ask: "" }], ["New"]);
  release();
  while (!c.idle()) await new Promise((r) => setTimeout(r, 5));
  assert.equal(c.get("a", "T")?.project, "Old");
  fs.rmSync(dir, { recursive: true, force: true });
});
