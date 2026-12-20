import test from "node:test";
import assert from "node:assert/strict";
import { createHarnessUpdates } from "./harnessUpdates.mjs";

const feed = (versions, calls = []) => async (url) => {
  calls.push(url);
  const pkg = url.replace("https://registry.npmjs.org/", "").replace("/latest", "");
  return versions[pkg] ? new Response(JSON.stringify({ version: versions[pkg] })) : new Response("", { status: 500 });
};

test("list reports only harnesses with a newer version, compares numerically, caches", async () => {
  const calls = [];
  const h = createHarnessUpdates({
    installed: async () => ({ claude: "2.1.9 (Claude Code)", codex: "codex-cli 0.166.0", cursor: "1.0.0" }),
    fetchImpl: feed({ "@anthropic-ai/claude-code": "2.1.10", "@openai/codex": "0.166.0" }, calls),
  });
  assert.deepEqual(await h.list(), { updates: [{ id: "claude", label: "Claude Code", installed: "2.1.9", latest: "2.1.10" }] });
  await h.list();
  assert.equal(calls.length, 2);
});

test("a failing feed drops the harness silently", async () => {
  const h = createHarnessUpdates({ installed: async () => ({ claude: "1.0.0", codex: "0.1.0" }), fetchImpl: feed({ "@openai/codex": "0.2.0" }) });
  assert.deepEqual((await h.list()).updates.map((u) => u.id), ["codex"]);
});

test("list invalidates cached updates when installed versions change", async () => {
  const versions = { claude: "1.0.0" };
  const calls = [];
  const h = createHarnessUpdates({
    installed: async () => versions,
    fetchImpl: feed({ "@anthropic-ai/claude-code": "2.0.0", "@openai/codex": "0.2.0" }, calls),
  });
  assert.equal((await h.list()).updates[0].installed, "1.0.0");
  versions.claude = "2.0.0";
  assert.deepEqual(await h.list(), { updates: [] });
  versions.codex = "0.1.0";
  assert.deepEqual((await h.list()).updates.map((u) => u.id), ["codex"]);
  delete versions.codex;
  assert.deepEqual(await h.list(), { updates: [] });
  await h.list();
  assert.equal(calls.length, 5);
});

test("update runs the fixed command and judges by the version afterwards", async () => {
  let ver = "2.0.0";
  const runs = [];
  let refreshed = 0;
  const h = createHarnessUpdates({
    installed: async () => ({ claude: `${ver} (Claude Code)` }),
    fetchImpl: feed({ "@anthropic-ai/claude-code": "2.1.0" }),
    run: async (file, args) => { runs.push([file, args]); ver = "2.1.0"; },
    refresh: async () => { refreshed++; },
    pathOf: async () => "C:/x/claude.exe",
  });
  assert.deepEqual(await h.update("claude"), { ok: true, version: "2.1.0" });
  assert.deepEqual(runs, [["C:/x/claude.exe", ["update"]]]);
  assert.equal(refreshed, 1);
});

test("update reports a stuck version, failures without detail, and 404 for unknown ids", async () => {
  const h = createHarnessUpdates({
    installed: async () => ({ codex: "codex-cli 0.1.0" }),
    fetchImpl: feed({ "@openai/codex": "0.2.0" }),
    run: async (file, args) => { assert.ok(args.includes("@openai/codex@latest")); },
  });
  assert.deepEqual(await h.update("codex"), { ok: false, error: "Still on 0.1.0 after updating." });
  const bad = createHarnessUpdates({ installed: async () => ({}), fetchImpl: feed({ "@openai/codex": "0.2.0" }), run: async () => { throw new Error("token abc123 leaked"); } });
  const r = await bad.update("codex");
  assert.equal(r.ok, false);
  assert.ok(!r.error.includes("abc123"));
  await assert.rejects(() => bad.update("cursor"), (e) => e.status === 404);
});

test("update names the other install when claude update lands somewhere else (CEOPS-386)", async () => {
  const h = createHarnessUpdates({
    installed: async () => ({ claude: "2.1.75 (Claude Code)" }),
    fetchImpl: feed({ "@anthropic-ai/claude-code": "2.1.323" }),
    run: async () => {},
    pathOf: async () => "/opt/homebrew/bin/claude",
    claudeInstalls: async () => [{ path: "/opt/homebrew/bin/claude", version: "2.1.75 (Claude Code)" }, { path: "/n/bin/claude", version: "2.1.323 (Claude Code)" }],
  });
  const r = await h.update("claude");
  assert.equal(r.ok, false);
  assert.match(r.error, /different install: \/n\/bin\/claude is on 2\.1\.323.*runs \/opt\/homebrew\/bin\/claude, still on 2\.1\.75/);
});

test("list stops offering claude once the refreshed probe reports the updated install", async () => {
  let v = "2.1.75 (Claude Code)";
  const h = createHarnessUpdates({ installed: async () => ({ claude: v }), fetchImpl: feed({ "@anthropic-ai/claude-code": "2.1.323" }), run: async () => { v = "2.1.323 (Claude Code)"; }, pathOf: async () => "/n/bin/claude" });
  assert.equal((await h.list()).updates.length, 1);
  assert.deepEqual(await h.update("claude"), { ok: true, version: "2.1.323" });
  assert.deepEqual(await h.list(), { updates: [] });
});

import { makePlatform } from "./platform.mjs";

const hung = (calls) => (url, opts) => new Promise((_, reject) => { calls.push(opts); opts.signal.addEventListener("abort", () => reject(opts.signal.reason)); });

test("a hung registry request is aborted by the timeout", async () => {
  const calls = [];
  const h = createHarnessUpdates({ installed: async () => ({ claude: "1.0.0" }), fetchImpl: hung(calls), fetchTimeoutMs: 20 });
  assert.deepEqual(await h.list(), { updates: [] });
  assert.ok(calls.length > 0 && calls.every((o) => o.signal));
});

test("update runs npm via the per-OS path and wraps claude.cmd on Windows", async () => {
  const ran = [];
  const mk = (platform, execPath, claude) => createHarnessUpdates({
    installed: async () => ({ claude: "9.9.9", codex: "9.9.9" }), fetchImpl: feed({ "@anthropic-ai/claude-code": "9.9.9", "@openai/codex": "9.9.9" }),
    run: async (...a) => { ran.push(a); }, platform: makePlatform({ platform, env: {}, home: "/h", exists: () => false }), execPath, pathOf: async (id) => (id === "claude" ? claude : null),
  });
  await mk("darwin", "/opt/node/bin/node", "/usr/local/bin/claude").update("codex");
  assert.deepEqual(ran.at(-1), ["/opt/node/bin/node", ["/opt/node/lib/node_modules/npm/bin/npm-cli.js", "install", "-g", "@openai/codex@latest"], {}]);
  await mk("win32", "C:\\n\\node.exe", "C:\\n\\claude.cmd").update("claude");
  assert.equal(ran.at(-1)[0], "cmd.exe");
  assert.equal(ran.at(-1)[2].windowsVerbatimArguments, true);
});

test("list does not cache when a feed fetch failed", async () => {
  let n = 0;
  const h = createHarnessUpdates({
    installed: async () => ({ claude: "1.0.0" }),
    fetchImpl: async () => { if (n++ === 0) throw new Error("offline"); return new Response(JSON.stringify({ version: "2.0.0" })); },
  });
  const t0 = Date.now();
  assert.deepEqual((await h.list()).updates, []);
  assert.deepEqual((await h.list()).updates, [], "a failure is cached for a minute");
  const realNow = Date.now;
  Date.now = () => t0 + 61_000;
  try { assert.deepEqual((await h.list()).updates.map((u) => u.id), ["claude"]); } finally { Date.now = realNow; }
});

test("codex updates itself from its own path and falls back to npm when that fails", async () => {
  const ran = [];
  let fail = false;
  const h = createHarnessUpdates({
    installed: async () => ({ codex: "codex-cli 0.169.0" }), fetchImpl: feed({ "@openai/codex": "0.169.0" }),
    run: async (file, args) => { ran.push([file, args]); if (fail && args[0] === "update") throw new Error("no such command"); },
    pathOf: async () => "/h/.local/bin/codex", execPath: "/n/bin/node",
  });
  assert.deepEqual(await h.update("codex"), { ok: true, version: "0.169.0" });
  assert.deepEqual(ran, [["/h/.local/bin/codex", ["update"]]]);
  fail = true;
  ran.length = 0;
  await h.update("codex");
  assert.deepEqual(ran.map((r) => r[0]), ["/h/.local/bin/codex", "/n/bin/node"]);
});
