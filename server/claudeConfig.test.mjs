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

test("an MCP server URL shows no user name or password, and a dotted name can be removed", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cc-test-"));
  const claudeJson = path.join(tmp, ".claude.json");
  fs.writeFileSync(claudeJson, JSON.stringify({ mcpServers: { "local.tools": { type: "http", url: "https://user:hunter2@example.invalid/mcp?key=k" } } }));
  const calls = [];
  const cfg = createClaudeConfig({ run: async (args) => { calls.push(args); return { code: 0, stdout: "", stderr: "" }; }, claudeJson, backupDir: path.join(tmp, "bk") });
  try {
    const [row] = cfg.mcp();
    assert.equal(row.url, "https://example.invalid/mcp");
    fs.writeFileSync(claudeJson, JSON.stringify({ mcpServers: { "local.tools": { type: "http", url: "https://user:pass@word@example.invalid/mcp#frag@x" } } }));
    assert.equal(cfg.mcp()[0].url, "https://example.invalid/mcp#frag@x", "a password with @ in it is hidden in full");
    await cfg.mcpRemove(row.name);
    assert.deepEqual(calls[0], ["mcp", "remove", "-s", "user", "local.tools"]);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test("the default runner starts Claude when it is a .cmd launcher that is not an npm shim", { skip: process.platform !== "win32" }, async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cc-test-"));
  const argvFile = path.join(tmp, "argv.json");
  const script = path.join(tmp, "fake.cjs");
  fs.writeFileSync(script, `require("node:fs").writeFileSync(${JSON.stringify(argvFile)}, JSON.stringify(process.argv.slice(2)));`);
  const launcher = path.join(tmp, "claude.cmd");
  fs.writeFileSync(launcher, `@"${process.execPath}" "${script}" %*\r\n`);
  const before = process.env.CANOPY_CLAUDE;
  process.env.CANOPY_CLAUDE = launcher;
  try {
    const cfg = createClaudeConfig({ claudeJson: path.join(tmp, ".claude.json"), backupDir: path.join(tmp, "bk") });
    await cfg.mcpRemove("old-server");
    assert.deepEqual(JSON.parse(fs.readFileSync(argvFile, "utf8")), ["mcp", "remove", "-s", "user", "old-server"]);
  } finally {
    if (before === undefined) delete process.env.CANOPY_CLAUDE; else process.env.CANOPY_CLAUDE = before;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("mcp masks secret-looking stdio args", async () => {
  const { maskArgs } = await import("./claudeConfig.mjs");
  assert.deepEqual(
    maskArgs(["-y", "pkg", "--token", "abc", "--api-key=def", "--port", "80", "sk-live123", "ghp_xyz", "xoxb-1-2", "--password", "--next"]),
    ["-y", "pkg", "--token", "***", "--api-key=***", "--port", "80", "***", "***", "***", "--password", "--next"],
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cc-mask-"));
  const claudeJson = path.join(dir, ".claude.json");
  fs.writeFileSync(claudeJson, JSON.stringify({ mcpServers: { s: { command: "npx", args: ["--token", "real-secret"] } } }));
  const cfg = createClaudeConfig({ run: async () => ({ code: 0, stdout: "", stderr: "" }), claudeJson, backupDir: path.join(dir, "b") });
  assert.deepEqual(cfg.mcp()[0].args, ["--token", "***"]);
  fs.rmSync(dir, { recursive: true, force: true });
});
