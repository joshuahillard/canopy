import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createClaudeConfig } from "./claudeConfig.mjs";

const listOut = JSON.stringify({
  installed: [{ id: "a@m", version: "1.0", enabled: true }],
  available: [
    { pluginId: "a@m", name: "a", description: "Plugin A", marketplaceName: "m", installCount: 5 },
    { pluginId: "b@m", name: "b", description: "Plugin B", marketplaceName: "m", installCount: 9 },
  ],
});

function setup() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cc-test-"));
  const claudeJson = path.join(tmp, ".claude.json");
  fs.writeFileSync(claudeJson, JSON.stringify({
    mcpServers: {
      s: { type: "stdio", command: "node", args: ["x.js"], env: { KEY: "secret" } },
      h: { type: "http", url: "https://x.test/mcp", headers: { Authorization: "Bearer zzz" } },
    },
  }));
  const calls = [];
  const run = async (args) => {
    calls.push({ args, backups: fs.existsSync(path.join(tmp, "bk")) ? fs.readdirSync(path.join(tmp, "bk")).length : 0 });
    return { code: 0, stdout: args[1] === "list" ? listOut : "", stderr: "" };
  };
  return { tmp, calls, cfg: createClaudeConfig({ run, claudeJson, backupDir: path.join(tmp, "bk") }) };
}

test("plugins normalizes and excludes installed from available", async () => {
  const { tmp, cfg } = setup();
  const p = await cfg.plugins();
  assert.deepEqual(p.installed, [{ id: "a@m", name: "a", marketplace: "m", version: "1.0", enabled: true, description: "Plugin A" }]);
  assert.deepEqual(p.available, [{ id: "b@m", name: "b", marketplace: "m", description: "Plugin B", installs: 9 }]);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("pluginAction rejects bad ids and actions", async () => {
  const { tmp, cfg, calls } = setup();
  await assert.rejects(cfg.pluginAction("x; rm", "enable"), (e) => e.status === 400);
  await assert.rejects(cfg.pluginAction("a@m", "nuke"), (e) => e.status === 400);
  assert.equal(calls.length, 0);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("plugin cache holds and clears after an action", async () => {
  const { tmp, cfg, calls } = setup();
  await cfg.plugins();
  await cfg.plugins();
  assert.equal(calls.filter((c) => c.args[1] === "list").length, 1);
  await cfg.pluginAction("a@m", "disable");
  assert.deepEqual(calls.find((c) => c.args[1] === "disable").args, ["plugin", "disable", "a@m", "-s", "user"]);
  assert.equal(calls.filter((c) => c.args[1] === "list").length, 2);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("mcp hides env and headers", () => {
  const { tmp, cfg } = setup();
  const list = cfg.mcp();
  assert.deepEqual(list, [
    { name: "s", type: "stdio", command: "node", args: ["x.js"] },
    { name: "h", type: "http", url: "https://x.test/mcp", args: [] },
  ]);
  const text = JSON.stringify(list);
  assert.ok(!text.includes("secret") && !text.includes("zzz"));
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("mcpAdd backs up before running; mcpRemove runs the CLI", async () => {
  const { tmp, cfg, calls } = setup();
  await assert.rejects(cfg.mcpAdd("bad name", { command: "x" }), (e) => e.status === 400);
  await assert.rejects(cfg.mcpAdd("ok", {}), (e) => e.status === 400);
  await cfg.mcpAdd("ok", { command: "x" });
  assert.equal(calls[0].backups, 1);
  assert.deepEqual(calls[0].args.slice(0, 4), ["mcp", "add-json", "-s", "user"]);
  const dir = path.join(tmp, "bk", fs.readdirSync(path.join(tmp, "bk"))[0]);
  assert.ok(fs.existsSync(path.join(dir, ".claude.json")));
  await cfg.mcpRemove("ok");
  assert.deepEqual(calls[1].args, ["mcp", "remove", "-s", "user", "ok"]);
  fs.rmSync(tmp, { recursive: true, force: true });
});
