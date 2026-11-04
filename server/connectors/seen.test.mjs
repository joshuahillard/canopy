import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { makePlatform } from "../platform.mjs";
import { createSeenStore } from "./seen.mjs";
import { createConnectors } from "./index.mjs";

const tmp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "seen-scratch-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const T1 = "2026-01-01T00:00:00Z", T2 = "2026-01-02T00:00:00Z";

test("empty store is unseeded", (t) => {
  const s = createSeenStore({ file: path.join(tmp(t), "x", "seen.json") });
  assert.deepEqual(s.get(), { seeded: false, items: {}, hiddenLinearTeams: [], hiddenLinearProjects: [] });
});

test("seed applies once and only when non-empty", (t) => {
  const s = createSeenStore({ file: path.join(tmp(t), "seen.json") });
  assert.equal(s.update({ seed: [] }).seeded, false);
  const a = s.update({ seed: [{ key: "github:a", updatedAt: T1 }, { key: "", updatedAt: T1 }, { key: "github:bad", updatedAt: "nope" }] });
  assert.deepEqual([a.seeded, a.items], [true, { "github:a": Date.parse(T1), "github:bad": 0 }]);
  assert.deepEqual(s.update({ seed: [{ key: "github:late", updatedAt: T1 }] }).items, a.items);
});

test("seen merges with max and unseen means missing or newer", (t) => {
  const s = createSeenStore({ file: path.join(tmp(t), "seen.json") });
  s.update({ seen: [{ key: "k", updatedAt: T2 }] });
  assert.equal(s.update({ seen: [{ key: "k", updatedAt: T1 }] }).items.k, Date.parse(T2));
  const { items } = s.get();
  const unseen = (key, at) => items[key] == null || Date.parse(at) > items[key];
  assert.deepEqual([unseen("k", T2), unseen("k", "2026-01-03T00:00:00Z"), unseen("other", T1)], [false, true, true]);
});

test("hidden lists replace and persist across stores", (t) => {
  const file = path.join(tmp(t), "seen.json");
  createSeenStore({ file }).update({ seed: [{ key: "k", updatedAt: T1 }], hiddenLinearTeams: ["t1", "t1", 5], hiddenLinearProjects: ["p"] });
  const again = createSeenStore({ file }).get();
  assert.deepEqual([again.seeded, again.hiddenLinearTeams, again.hiddenLinearProjects], [true, ["t1"], ["p"]]);
  assert.deepEqual(createSeenStore({ file }).update({ hiddenLinearTeams: [] }).hiddenLinearProjects, ["p"]);
});

test("items cap drops the oldest keys", (t) => {
  const s = createSeenStore({ file: path.join(tmp(t), "seen.json") });
  const seen = Array.from({ length: 5003 }, (_, i) => ({ key: `k${i}`, updatedAt: new Date(1e12 + i * 1000).toISOString() }));
  const { items } = s.update({ seen });
  assert.equal(Object.keys(items).length, 5000);
  assert.ok(!("k0" in items) && "k5002" in items);
});

test("GET and POST /api/connectors/inbox-seen use dataRoot/inbox-seen.json", async (t) => {
  const root = tmp(t);
  const platform = makePlatform({ platform: "linux", home: "/home/x", env: { CANOPY_DATA_ROOT: root } });
  const h = createConnectors({ dirs: [], platform });
  const call = (method, body) => new Promise((resolve) => {
    const json = (_res, status, data) => resolve({ status, data });
    const handled = h.handle({ method }, {}, new URL("/api/connectors/inbox-seen", "http://x"), { json, readBody: (_q, _r, cb) => cb(body ?? {}) });
    assert.equal(handled, true);
  });
  assert.equal((await call("GET")).data.seeded, false);
  const post = await call("POST", { seed: [{ key: "github:a", updatedAt: T1 }] });
  assert.deepEqual([post.status, post.data.seeded], [200, true]);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, "inbox-seen.json"), "utf8")).items["github:a"], Date.parse(T1));
  assert.equal((await call("GET")).data.items["github:a"], Date.parse(T1));
  assert.equal((await call("DELETE")).status, 405);
});

test("accepts the web client's { key: updatedAtMs } form", (t) => {
  const s = createSeenStore({ file: path.join(tmp(t), "seen.json") });
  s.update({ seed: { "github:a": Date.parse(T1) } });
  s.update({ seen: { "github:a": Date.parse(T2), "linear:b": Date.parse(T1) } });
  assert.deepEqual(s.get().items, { "github:a": Date.parse(T2), "linear:b": Date.parse(T1) });
  assert.equal(s.get().seeded, true);
});

test("stored seen keys for blocked GitHub owners are dropped", (t) => {
  const file = path.join(tmp(t), "seen.json");
  fs.writeFileSync(file, JSON.stringify({ seeded: true, items: { "github:https://github.com/mavenagi-apps/MavenOS/pull/7": 1, "github:https://github.com/o/r/pull/1": 2, "linear:x": 3 } }));
  const s = createSeenStore({ file });
  assert.deepEqual(Object.keys(s.get().items), ["github:https://github.com/o/r/pull/1", "linear:x"]);
  s.update({ seen: { "github:https://github.com/mavenagi/y/pull/1": 5 } });
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(file, "utf8")).items).some((k) => /mavenagi/i.test(k)), false);
});
