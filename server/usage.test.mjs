import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scanUsage, getUsage, _resetUsage, CACHE_VERSION } from "./usage.mjs";
import { estimatedCost } from "../web/src/numbers.ts";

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

test("days older than 366 days are left out", async () => {
  _resetUsage();
  const now = new Date(2027, 9, 31, 12).getTime();
  const res = await scanUsage({ ...scratch("old"), now });
  assert.deepEqual(res.days.map((d) => d.day), [D2]);
});
