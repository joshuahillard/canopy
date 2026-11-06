import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { getFacts, sessionProjects, usageVersion, scanUsage, _resetUsage } from "./usage.mjs";
import { estimatedCost } from "../web/src/numbers.ts";

const SCRATCH = path.join(os.tmpdir(), "canopy-night", `usagefacts-${process.pid}`);
const NOW = new Date(2026, 10, 1, 12).getTime();
const at = (d, h, m, s = 0) => new Date(2026, 9, d, h, m, s).toISOString();
const dk = (d) => `2026-10-${String(d).padStart(2, "0")}`;
after(() => { _resetUsage(); fs.rmSync(SCRATCH, { recursive: true, force: true }); });

const write = (file, lines) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
};
const usage = { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 1000, cache_creation_input_tokens: 300,
  cache_creation: { ephemeral_5m_input_tokens: 200, ephemeral_1h_input_tokens: 100 } };
const asst = (ts, cwd, id, content = [], model = "claude-opus-4-8") =>
  ({ type: "assistant", timestamp: ts, cwd, message: { role: "assistant", model, id, content, usage } });

function setup(name) {
  const dir = path.join(SCRATCH, name);
  fs.mkdirSync(dir, { recursive: true });
  _resetUsage();
  return { dir, opts: { claudeRoot: path.join(dir, "claude"), codexRoot: path.join(dir, "codex"), cachePath: path.join(dir, "cache.json"), now: NOW, host: "TEST-PC" } };
}
const facts = async (opts, extra = {}) => { await scanUsage(opts); return getFacts({ ...opts, ...extra }); };

test("activeMinutes is a union, agentMinutes sums, days filter", async () => {
  const { dir, opts } = setup("union");
  write(path.join(dir, "claude/p/aaa.jsonl"), [asst(at(30, 10, 0, 5), "C:/x/a", "m1"), asst(at(30, 10, 1, 5), "C:/x/a", "m2"), asst(at(31, 9, 0, 5), "C:/x/a", "m3")]);
  write(path.join(dir, "claude/p/bbb.jsonl"), [asst(at(30, 10, 1, 10), "C:/x/b", "m4"), asst(at(30, 10, 2, 10), "C:/x/b", "m5")]);
  const all = await facts(opts);
  assert.deepEqual(all.activeMinutes, { [dk(30)]: 3, [dk(31)]: 1 });
  assert.equal(all.sessions.aaa.agentMinutes, 3);
  assert.equal(all.sessions.bbb.agentMinutes, 2);
  assert.equal(all.sessions.aaa.host, "TEST-PC");
  const one = await getFacts({ ...opts, from: dk(31), to: dk(31) });
  assert.deepEqual(one.activeMinutes, { [dk(31)]: 1 });
  assert.deepEqual(one.rows.map((r) => r.session), ["aaa"]);
  assert.equal(one.sessions.bbb, undefined);
  assert.equal(one.sessions.aaa.agentMinutes, 1);
});

test("token kinds stay separate and cost matches estimatedCost", async () => {
  const { dir, opts } = setup("kinds");
  write(path.join(dir, "claude/p/aaa.jsonl"), [asst(at(30, 14, 5), "C:/x/a", "m1"), asst(at(30, 14, 6), "C:/x/a", "m2")]);
  const res = await facts(opts, { titles: { aaa: "Hello" } });
  assert.equal(res.rows.length, 1);
  const r = res.rows[0];
  const one = estimatedCost("claude-opus-4-8", { input: 100, output: 50, cacheRead: 1000, cacheWrite: 200, cacheWrite1h: 100 });
  assert.deepEqual([r.day, r.hour, r.model, r.msgs], [dk(30), 14, "claude-opus-4-8", 2]);
  assert.deepEqual([r.input, r.output, r.cacheWrite, r.cacheRead], [200, 100, 600, 2000]);
  assert.ok(Math.abs(r.cost - 2 * one) < 1e-9);
  assert.equal(res.sessions.aaa.title, "Hello");
  assert.equal(res.sessions.aaa.old, false);
  const old = await getFacts({ ...opts, historySince: at(31, 0, 0) });
  assert.equal(old.sessions.aaa.old, true);
});

test("hiddenFolders drops the session; subagent folds into parent", async () => {
  const { dir, opts } = setup("hide");
  write(path.join(dir, "claude/p/aaa.jsonl"), [asst(at(30, 10, 0), "C:/x/a", "m1")]);
  write(path.join(dir, "claude/p/aaa/subagents/agent-1.jsonl"), [asst(at(30, 10, 3), "C:/x/a", "m2")]);
  const res = await facts(opts);
  assert.deepEqual(Object.keys(res.sessions), ["aaa"]);
  assert.equal(res.rows[0].msgs, 2);
  const hidden = await getFacts({ ...opts, hiddenFolders: ["C:/x/a"] });
  assert.deepEqual(hidden.rows, []);
});

test("project comes from touched paths, not cwd; codex counts tools", async () => {
  const { dir, opts } = setup("project");
  const repo = path.join(dir, "repos", "widget");
  fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
  fs.mkdirSync(path.join(repo, "src"), { recursive: true });
  const file = path.join(repo, "src", "a.js").replaceAll("\\", "/");
  const edit = [{ type: "tool_use", id: "t1", name: "Edit", input: { file_path: file } }];
  write(path.join(dir, "claude/p/aaa.jsonl"), [asst(at(30, 10, 0), "C:/elsewhere", "m1", edit)]);
  write(path.join(dir, "codex/2026/rollout-2026-10-30T10-00-00-11111111-2222-3333-4444-555555555555.jsonl"), [
    { type: "turn_context", payload: { model: "gpt-5.5", cwd: "C:/elsewhere" } },
    { type: "response_item", timestamp: at(30, 11, 0), payload: { type: "function_call", name: "shell", arguments: JSON.stringify({ command: ["cat", file] }) } },
    { type: "event_msg", timestamp: at(30, 11, 1), payload: { type: "token_count", info: { last_token_usage: { input_tokens: 500, cached_input_tokens: 400, output_tokens: 20 }, total_token_usage: { n: 1 } } } },
  ]);
  // The fixture lives under the OS temp dir, which the classifier treats as scratch; point temp elsewhere for this scan.
  const env = { TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR };
  process.env.TEMP = process.env.TMP = process.env.TMPDIR = path.join(dir, "not-the-fixture");
  let res, projects;
  try {
    res = await facts(opts, { names: { widget: "Widget Pro" } });
    projects = sessionProjects({ widget: "Widget Pro" });
  } finally {
    for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
  assert.equal(res.sessions.aaa.project, "Widget Pro");
  assert.equal(res.sessions.aaa.folder, "C:/elsewhere");
  const cx = res.rows.find((r) => r.engine === "codex");
  assert.deepEqual([cx.input, cx.output, cx.cacheRead, cx.cost], [100, 20, 400, 0]);
  assert.equal(cx.project, "Widget Pro");
  assert.deepEqual(res.tools.find((t) => t.session === "aaa"), { day: dk(30), session: "aaa", tool: "Edit", calls: 1, errors: 0 });
  assert.equal(projects.aaa, "Widget Pro");
  assert.equal(typeof usageVersion(), "number");
});

test("a chat starts at its first prompt, not its first reply, and facts say while the first scan runs", async () => {
  const { dir, opts } = setup("start");
  const prompt = { type: "user", timestamp: at(30, 12, 0), cwd: "C:/x/a", message: { role: "user", content: "hi" } };
  write(path.join(dir, "claude/p/aaa.jsonl"), [prompt, asst(at(30, 12, 2), "C:/x/a", "m1")]);
  const pending = getFacts({ ...opts, historySince: at(30, 12, 1) });
  assert.equal((await pending).scanning, true);
  const f = await facts(opts, { historySince: at(30, 12, 1) });
  assert.equal(f.scanning, false);
  assert.equal(f.sessions.aaa.started, at(30, 12, 0));
  assert.equal(f.sessions.aaa.old, true);
});

test("a cache written before chats started at their first prompt is read again", async () => {
  const { dir, opts } = setup("start-migrate");
  const prompt = { type: "user", timestamp: at(30, 12, 0), cwd: "C:/x/a", message: { role: "user", content: "hi" } };
  write(path.join(dir, "claude/p/aaa.jsonl"), [prompt, asst(at(30, 12, 2), "C:/x/a", "m1")]);
  await scanUsage(opts);
  const cache = JSON.parse(fs.readFileSync(opts.cachePath, "utf8"));
  cache.version = 7;
  for (const f of Object.values(cache.files)) f.meta.first = Date.parse(at(30, 12, 2));
  fs.writeFileSync(opts.cachePath, JSON.stringify(cache));
  _resetUsage();
  const f = await facts(opts, { historySince: at(30, 12, 1) });
  assert.equal(f.sessions.aaa.started, at(30, 12, 0));
  assert.equal(f.sessions.aaa.old, true);
});
