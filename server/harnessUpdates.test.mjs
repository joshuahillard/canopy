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

test("update runs the fixed command and judges by the version afterwards", async () => {
  let ver = "2.0.0";
  const runs = [];
  let refreshed = 0;
  const h = createHarnessUpdates({
    installed: async () => ({ claude: `${ver} (Claude Code)` }),
    fetchImpl: feed({ "@anthropic-ai/claude-code": "2.1.0" }),
    run: async (file, args) => { runs.push([file, args]); ver = "2.1.0"; },
    refresh: async () => { refreshed++; },
    claudePath: async () => "C:/x/claude.exe",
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
