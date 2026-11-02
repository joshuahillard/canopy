import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { applySetup, createSetup, defaultConfig, detect, detectHooks, localName } from "./setup.mjs";
import { createServer } from "./server.mjs";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "canopy-setup-"));
const listen = (s) => new Promise((r) => s.listen(0, "127.0.0.1", () => r(s.address().port)));
const close = (s) => { s.closeClients(); s.closeAllConnections(); return new Promise((r) => s.close(r)); };

test("defaults name the local machine and leave setup open", () => {
  const c = defaultConfig();
  assert.equal(c.setupDone, false);
  assert.equal(c.correctionsQueue, null);
  assert.deepEqual(c.machines.map((m) => [m.name, m.local]), [[localName(), true]]);
});

test("validation rejects empty, duplicate and non-local machine lists", () => {
  const c = defaultConfig();
  for (const machines of [[], [{ name: "" }], [{ name: "A", local: true }, { name: "a" }], [{ name: "A" }]]) {
    assert.throws(() => applySetup(c, { machines }), (e) => e.status === 400);
  }
  assert.throws(() => applySetup(c, { setupDone: "yes" }), (e) => e.status === 400);
  const next = applySetup(c, { machines: [{ name: "box", local: true, ip: " ", ssh: "me@box" }], correctionsQueue: "" });
  assert.deepEqual(next.machines, [{ name: "BOX", label: "BOX", local: true, ssh: "me@box" }]);
  assert.equal(next.correctionsQueue, null);
});

test("put writes the file and a new instance reads it back", () => {
  const dir = tmp();
  const file = path.join(dir, "canopy.json");
  try {
    const s = createSetup({ file });
    assert.equal(fs.existsSync(file), false);
    const v = s.put({ user: "Sam", setupDone: true, machines: [{ name: "A", local: true }, { name: "B", ip: "192.168.1.9" }] });
    assert.equal(v.localMachine, "A");
    assert.equal(v.configPath, file);
    const again = createSetup({ file }).view();
    assert.equal(again.user, "Sam");
    assert.equal(again.setupDone, true);
    assert.deepEqual(again.machines.map((m) => m.name), ["A", "B"]);
    assert.deepEqual(fs.readdirSync(dir), ["canopy.json"]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("detectHooks finds the Canopy hook url and ignores other hooks", () => {
  const dir = tmp();
  const settings = path.join(dir, "settings.json");
  try {
    assert.deepEqual(detectHooks(settings), { installed: false, url: null, settingsPath: settings });
    fs.writeFileSync(settings, JSON.stringify({ hooks: {
      PreToolUse: [{ hooks: [{ type: "command", command: "guard.sh http://other/hooks/x" }] }],
      Stop: [{ hooks: [{ type: "command", command: 'curl.exe -s -H "X-Agent-Host: $COMPUTERNAME" --data-binary @- http://localhost:8790/hooks/Stop' }] }],
    } }));
    assert.deepEqual(detectHooks(settings), { installed: true, url: "http://localhost:8790", settingsPath: settings });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("detect reports engines from the local probe and Obsidian vaults", () => {
  const dir = tmp();
  const obsidian = path.join(dir, "obsidian.json");
  fs.writeFileSync(obsidian, JSON.stringify({ vaults: { a: { path: path.join(dir, "Notes"), open: true } } }));
  try {
    const engines = { get: () => ({ hosts: { BOX: { engines: { claude: { version: "2.1", path: "C:/c.exe", models: [] } } } } }) };
    const d = detect({ engines, local: "BOX", claudeSettings: path.join(dir, "none.json"), obsidian });
    assert.deepEqual(d.engines.find((e) => e.id === "claude"), { id: "claude", installed: true, version: "2.1", path: "C:/c.exe" });
    assert.deepEqual(d.engines.find((e) => e.id === "grok"), { id: "grok", installed: false, version: null, path: null });
    assert.deepEqual(d.vaults, [{ name: "Notes", path: path.join(dir, "Notes") }]);
    assert.equal(d.hooks.installed, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("setup and health routes: read, write, refuse cross-site, map ip to machine", async () => {
  const dir = tmp();
  const setup = createSetup({ file: path.join(dir, "canopy.json") });
  setup.put({ machines: [{ name: "A", local: true }, { name: "B", ip: "127.0.0.1" }] });
  const server = createServer({ dataDir: path.join(dir, "events"), setup, claudeSettings: path.join(dir, "settings.json") });
  const port = await listen(server);
  const url = (p) => `http://127.0.0.1:${port}${p}`;
  const put = (body, headers = {}) => fetch(url("/api/setup"), { method: "PUT", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  try {
    assert.equal((await (await fetch(url("/api/setup"))).json()).localMachine, "A");
    assert.equal((await put({ setupDone: true }, { origin: "http://evil.example" })).status, 403);
    const bad = await put({ machines: [{ name: "A", local: true }, { name: "A" }] });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).error, /twice/);
    assert.equal((await (await put({ setupDone: true })).json()).setupDone, true);

    await fetch(url("/hooks/Stop"), { method: "POST", body: JSON.stringify({ session_id: "s" }) });
    await fetch(url("/hooks/Stop"), { method: "POST", headers: { "x-agent-host": "GHOST" }, body: "{}" });
    await server.flush();
    const h = await (await fetch(url("/api/health"))).json();
    assert.equal(h.server.port, port);
    assert.equal(h.hooks.installed, false);
    const b = h.machines.find((m) => m.name === "B");
    assert.equal(b.events24h, 1);
    assert.equal(b.lastEventName, "Stop");
    assert.equal(h.machines.find((m) => m.name === "A").lastEvent, null);
    assert.deepEqual(h.unknownHosts.map((u) => u.name), ["GHOST"]);

    const d = await (await fetch(url("/api/setup/detect"))).json();
    assert.equal(d.engines.length, 4);
  } finally {
    await close(server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
