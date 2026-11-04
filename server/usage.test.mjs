import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scanUsage, getUsage, _resetUsage, CACHE_VERSION } from "./usage.mjs";
import { estimatedCost } from "../web/src/numbers.ts";
import { PRICES } from "../web/src/prices.ts";

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "usage");
const SCRATCH = path.join(os.tmpdir(), "canopy-night", `usage-${process.pid}`);
const NOW = new Date(2026, 10, 1, 12).getTime();
const dayKey = (iso) => {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const D1 = dayKey("2026-10-30T12:00:00Z");
const D2 = dayKey("2026-10-31T12:00:00Z");
const round = (n) => Math.round(n * 100) / 100;

function scratch(name) {
  const dir = path.join(SCRATCH, name);
  fs.cpSync(FIXTURES, dir, { recursive: true });
  return { claudeRoot: path.join(dir, "claude"), codexRoot: path.join(dir, "codex"), cachePath: path.join(dir, "usage-cache.json"), now: NOW };
}
const byDay = (res) => Object.fromEntries(res.days.map((d) => [d.day, d]));

after(() => { _resetUsage(); fs.rmSync(SCRATCH, { recursive: true, force: true }); });

test("scanUsage rolls up Claude and Codex transcripts per local day", async () => {
  _resetUsage();
  const opts = scratch("basic");
  const res = await scanUsage(opts);
  const days = byDay(res);
  assert.equal(res.scanning, false);
  assert.deepEqual(res.sources, [{ engine: "claude", files: 2, scanned: 2 }, { engine: "codex", files: 1, scanned: 1 }]);
  assert.deepEqual(res.days.map((d) => d.day), [D1, D2]);

  const opusCost = estimatedCost("claude-opus-4-8", { input: 100, output: 50, cacheRead: 1000, cacheWrite: 200, cacheWrite1h: 0 })
    + estimatedCost("claude-opus-4-8", { input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 });
  // msg_1 appears on two lines and counts once; cache reads are not tokens.
  assert.deepEqual(days[D1].byModel["claude-opus-4-8"], { tokens: 365, cost: opusCost, msgs: 2 });
  assert.deepEqual(days[D1].byModel["gpt-5.5"], { tokens: 1170, cost: 0, msgs: 2 });
  assert.deepEqual(days[D1].byFolder["C:/proj/b"], { tokens: 1170, cost: 0 });
  assert.equal(days[D1].byFolder["C:/proj/a"].tokens, 365);
  assert.equal(days[D1].activeMinutes, 3);

  assert.deepEqual(Object.keys(days[D2].byModel).sort(), ["claude-haiku-4-5", "claude-sonnet-4-6"]);
  assert.equal(days[D2].byModel["claude-sonnet-4-6"].tokens, 102);
  assert.equal(days[D2].byModel["claude-haiku-4-5"].tokens, 10);
  assert.deepEqual(days[D2].agents, { Explore: { ok: 1, failed: 0 }, "general-purpose": { ok: 0, failed: 1 } });
  assert.deepEqual(days[D1].agents, {});
  assert.equal(days[D2].activeMinutes, 2);

  const cache = JSON.parse(fs.readFileSync(opts.cachePath, "utf8"));
  assert.equal(cache.version, CACHE_VERSION);
  assert.equal(Object.keys(cache.files).length, 3);
});

test("hiddenFolders drops matching folders and their sessions, case and separators ignored", async () => {
  _resetUsage();
  const days = byDay(await scanUsage({ ...scratch("hidden"), hiddenFolders: ["c:\\PROJ\\A"] }));
  assert.deepEqual(Object.keys(days[D1].byFolder), ["C:/proj/b"]);
  assert.ok(Object.values(days[D1].bySession).every((s) => s.folder === "C:/proj/b"));
  assert.equal(days[D1].byModel["claude-opus-4-8"].tokens, 365);
  // Whole segments only: a prefix of a folder name hides nothing; a trailing slash still hides the folder itself.
  _resetUsage();
  const partial = byDay(await scanUsage({ ...scratch("hidden-partial"), hiddenFolders: ["C:/pro", "proj/b/"] }));
  assert.deepEqual(Object.keys(partial[D1].byFolder), ["C:/proj/a"]);
});

test("appended lines resume from the cached offset and count once", async () => {
  _resetUsage();
  const opts = scratch("resume");
  const before = byDay(await scanUsage(opts));
  const file = path.join(opts.claudeRoot, "proj-a", "session1.jsonl");
  // Same-length edit to an already-read line: a resumed scan must not see it.
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replaceAll('"output_tokens":50', '"output_tokens":99'));
  const lines = fs.readFileSync(file, "utf8").trim().split("\n");
  const appended = {
    type: "assistant", timestamp: "2026-10-31T13:00:00Z", cwd: "C:/proj/a",
    message: { model: "claude-sonnet-4-6", id: "msg_4", role: "assistant", content: [], usage: { input_tokens: 40, output_tokens: 2 } },
  };
  fs.appendFileSync(file, `${lines.at(-1)}\n${JSON.stringify(appended)}\n`);

  _resetUsage();
  const after_ = byDay(await scanUsage(opts));
  assert.equal(after_[D1].byModel["claude-opus-4-8"].tokens, before[D1].byModel["claude-opus-4-8"].tokens);
  assert.equal(after_[D2].byModel["claude-sonnet-4-6"].tokens, 102 + 42);
  assert.equal(after_[D2].byModel["claude-sonnet-4-6"].msgs, 2);
  assert.equal(after_[D2].activeMinutes, before[D2].activeMinutes + 1);

  // A file that shrinks is read again from the start.
  fs.writeFileSync(file, `${lines[0]}\n${lines[1]}\n`);
  const shrunk = byDay(await scanUsage(opts));
  assert.equal(shrunk[D1].byModel["claude-opus-4-8"].tokens, 100 + 99 + 200);
  assert.equal(shrunk[D2].byModel["claude-sonnet-4-6"], undefined);

  fs.rmSync(path.join(opts.codexRoot, "2026"), { recursive: true });
  const gone = byDay(await scanUsage(opts));
  // Claude Code deletes old transcripts; their history stays in the year view.
  assert.equal(gone[D1].byModel["gpt-5.5"].tokens, 1170);
});

test("getUsage returns at once with scanning true, then serves the finished scan", async () => {
  _resetUsage();
  const opts = scratch("bg");
  const first = await getUsage(opts);
  assert.equal(first.scanning, true);
  const done = await scanUsage(opts);
  assert.equal(done.scanning, false);
  assert.equal(done.days.length, 2);
  assert.deepEqual((await getUsage(opts)).days, done.days);
});

test("no age cutoff: days older than a year stay for All time", async () => {
  _resetUsage();
  const now = new Date(2027, 9, 31, 12).getTime();
  const res = await scanUsage({ ...scratch("old"), now });
  assert.deepEqual(res.days.map((d) => d.day), [D1, D2]);
});

const ROLLOUT = "019a1b2c-3d4e-7f80-9a1b-2c3d4e5f6a7b";
const sum = (rec) => Object.values(rec).reduce((a, v) => ({ tokens: a.tokens + v.tokens, cost: a.cost + v.cost }), { tokens: 0, cost: 0 });
const sumHours = (d) => d.hours.reduce((a, n) => a + n, 0);

function checkTotals(res) {
  for (const d of res.days) {
    const s = sum(d.bySession);
    const m = sum(d.byModel);
    assert.equal(s.tokens, m.tokens, d.day);
    assert.ok(Math.abs(s.cost - m.cost) < 1e-12, d.day);
    assert.equal(d.hours.length, 24);
    assert.equal(sumHours(d), d.activeMinutes, d.day);
  }
}

test("bySession keys chats by session id and matches byModel totals", async () => {
  _resetUsage();
  const res = await scanUsage(scratch("sessions"));
  const days = byDay(res);
  checkTotals(res);
  // The subagent transcript under session1/subagents/ adds to session1.
  assert.deepEqual(Object.keys(days[D2].bySession), ["session1"]);
  assert.equal(days[D2].bySession.session1.tokens, 102 + 10);
  assert.equal(days[D2].bySession.session1.folder, "C:/proj/a");
  assert.equal(days[D2].bySession.session1.engine, "claude");
  assert.deepEqual(days[D1].bySession[ROLLOUT], { tokens: 1170, cost: 0, minutes: 2, engine: "codex", folder: "C:/proj/b" });
  // Each chat's minutes add up to the day's active minutes.
  for (const d of Object.values(days)) assert.equal(Object.values(d.bySession).reduce((n, s) => n + s.minutes, 0), d.activeMinutes);
  assert.equal(days[D1].hours[new Date("2026-10-30T12:00:05Z").getHours()], sumHours(days[D1]));
});

test("resume after append keeps bySession and hours correct", async () => {
  _resetUsage();
  const opts = scratch("resume-sessions");
  const before = byDay(await scanUsage(opts));
  const file = path.join(opts.claudeRoot, "proj-a", "session1.jsonl");
  const appended = {
    type: "assistant", timestamp: "2026-10-31T15:30:00Z", cwd: "C:/proj/a",
    message: { model: "claude-sonnet-4-6", id: "msg_5", role: "assistant", content: [], usage: { input_tokens: 40, output_tokens: 2 } },
  };
  fs.appendFileSync(file, `${JSON.stringify(appended)}\n`);
  _resetUsage();
  const res = await scanUsage(opts);
  checkTotals(res);
  const after_ = byDay(res);
  assert.equal(after_[D2].bySession.session1.tokens, before[D2].bySession.session1.tokens + 42);
  const h = new Date(appended.timestamp).getHours();
  assert.equal(after_[D2].hours[h], before[D2].hours[h] + 1);
  assert.equal(sumHours(after_[D2]), sumHours(before[D2]) + 1);
});

test("an older cache version keeps the history of deleted transcripts and re-reads live files", async () => {
  _resetUsage();
  const opts = scratch("migrate");
  const first = byDay(await scanUsage(opts));
  const cache = JSON.parse(fs.readFileSync(opts.cachePath, "utf8"));
  const gonePath = path.join(path.dirname(opts.claudeRoot), "claude", "deleted-session.jsonl");
  cache.files[gonePath] = { engine: "claude", size: 10, mtimeMs: 1, offset: 10, ids: [], pending: {}, codex: {}, minutes: [], gone: true,
    days: { [D1]: { byModel: { "claude-opus-4-8": { tokens: 1000, cost: 1, msgs: 1 } }, byFolder: {}, agents: {}, activeMinutes: 0 } } };
  cache.version = CACHE_VERSION - 1;
  fs.writeFileSync(opts.cachePath, JSON.stringify(cache));
  _resetUsage();
  const after_ = byDay(await scanUsage(opts));
  assert.equal(after_[D1].byModel["claude-opus-4-8"].tokens, first[D1].byModel["claude-opus-4-8"].tokens + 1000, "live files counted once, deleted file kept");
  // The old entry has no tools or cache; live files are re-read with them.
  assert.equal(after_[D1].tools.Agent.calls, 1);
  assert.equal(after_[D1].cache["claude-opus-4-8"].reads, 1000);
});

function toolsScratch(name) {
  const dir = path.join(SCRATCH, name);
  fs.cpSync(path.join(FIXTURES, "tools"), dir, { recursive: true });
  return { claudeRoot: path.join(dir, "claude"), codexRoot: path.join(dir, "codex"), cachePath: path.join(dir, "usage-cache.json"), now: NOW };
}

test("tool calls count each tool_use id once and errors land on the result's day", async () => {
  _resetUsage();
  const days = byDay(await scanUsage(toolsScratch("tools")));
  assert.deepEqual(days[D1].tools, {
    Bash: { calls: 1, errors: 0 }, Read: { calls: 1, errors: 0 },
    shell: { calls: 1, errors: 0 }, apply_patch: { calls: 1, errors: 0 },
  });
  assert.deepEqual(days[D2].tools, { Bash: { calls: 0, errors: 1 } });
});

test("cache reads and savings follow the price table, once per message", async () => {
  _resetUsage();
  const days = byDay(await scanUsage(toolsScratch("cache")));
  const p = PRICES["claude-opus-5-5"];
  assert.equal(days[D1].cache["claude-opus-5-5"].reads, 1000);
  assert.ok(Math.abs(days[D1].cache["claude-opus-5-5"].saved - 1000 * (p.input - p.cacheRead) / 1e6) < 1e-12);
  assert.deepEqual(days[D1].cache["gpt-5.5"], { reads: 400, saved: 0 });
});

test("a rescan that reads nothing new leaves the cache file alone", async () => {
  _resetUsage();
  const opts = scratch("unchanged");
  await scanUsage(opts);
  const before = fs.statSync(opts.cachePath).mtimeMs;
  await new Promise((r) => setTimeout(r, 30));
  await scanUsage(opts);
  assert.equal(fs.statSync(opts.cachePath).mtimeMs, before);
  assert.equal(fs.readdirSync(path.dirname(opts.cachePath)).some((n) => n.endsWith(".tmp")), false);
});

test("a failed cache write stays dirty and a later scan writes once the path works", async () => {
  _resetUsage();
  const opts = scratch("badcache");
  const blocker = path.join(path.dirname(opts.cachePath), "blocker");
  fs.writeFileSync(blocker, "x");
  const good = opts.cachePath;
  opts.cachePath = path.join(blocker, "sub", "usage-cache.json");
  await scanUsage(opts);
  assert.equal(fs.existsSync(good), false);
  fs.rmSync(blocker);
  await scanUsage({ ...opts, force: true });
  assert.equal(fs.existsSync(opts.cachePath), true);
});
