import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { applySetup, createSetup, defaultConfig, detect, detectHooks, fillRemoteHomes, localName } from "./setup.mjs";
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
  for (const machines of [[], [{ name: "" }], [{ name: "A", local: true }, { name: "B" }, { name: "b" }], [{ name: "A" }], [{ local: true }, { name: localName() }]]) {
    assert.throws(() => applySetup(c, { machines }), (e) => e.status === 400);
  }
  assert.throws(() => applySetup(c, { setupDone: "yes" }), (e) => e.status === 400);
  const next = applySetup(c, { machines: [{ name: "box", label: "Box", local: true, ip: " ", ssh: "me@box" }], correctionsQueue: "" });
  assert.deepEqual(next.machines, [{ name: localName(), label: "Box", local: true, ssh: "me@box" }]);
  assert.equal(next.correctionsQueue, null);
});

test("ssh accepts only user@host or host", () => {
  const c = defaultConfig();
  const withSsh = (ssh) => applySetup(c, { machines: [{ local: true }, { name: "B", ssh }] });
  for (const ok of ["b", "me@b-2.lan", "my_user@B.local"]) assert.equal(withSsh(ok).machines[1].ssh, ok);
  for (const ssh of ["-oProxyCommand=calc", "me@-oProxyCommand=calc", "-x@b", "me@b c", "me@b;calc", "a@b@c", "me@$(calc)"]) {
    assert.throws(() => withSsh(ssh), (e) => e.status === 400, ssh);
  }
});

test("hiddenFolders is an optional list of non-empty strings", () => {
  const c = defaultConfig();
  assert.equal(c.hiddenFolders, undefined);
  assert.deepEqual(applySetup(c, { hiddenFolders: [" Work Vault "] }).hiddenFolders, ["Work Vault"]);
  for (const hiddenFolders of ["Work Vault", [""], [1]]) assert.throws(() => applySetup(c, { hiddenFolders }), (e) => e.status === 400);
});

test("contentNames defaults to the seed, validates, and a file without it reads as the seed", () => {
  const c = defaultConfig();
  assert.deepEqual(c.contentNames, { "canopy": "Canopy", "agent-watch": "Canopy" });
  assert.deepEqual(applySetup(c, { contentNames: { " a ": " B " } }).contentNames, { a: "B" });
  for (const contentNames of [null, [], "x", { a: "" }, { a: 1 }, { "": "x" }]) assert.throws(() => applySetup(c, { contentNames }), (e) => e.status === 400);
  const dir = tmp();
  try {
    const file = path.join(dir, "canopy.json");
    fs.writeFileSync(file, JSON.stringify({ user: "x" }));
    assert.deepEqual(createSetup({ file }).view().contentNames, { "canopy": "Canopy", "agent-watch": "Canopy" });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("put writes the file and a new instance reads it back", () => {
  const dir = tmp();
  const file = path.join(dir, "canopy.json");
  try {
    const s = createSetup({ file });
    assert.equal(fs.existsSync(file), false);
    const v = s.put({ user: "Sam", setupDone: true, machines: [{ name: "A", local: true }, { name: "B", ip: "192.168.1.9" }] });
    assert.equal(v.localMachine, localName());
    assert.equal(v.configPath, file);
    const again = createSetup({ file }).view();
    assert.equal(again.user, "Sam");
    assert.equal(again.setupDone, true);
    assert.deepEqual(again.machines.map((m) => m.name), [localName(), "B"]);
    assert.deepEqual(fs.readdirSync(dir), ["canopy.json"]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a BOM is skipped and a broken file is never overwritten", () => {
  const dir = tmp();
  const file = path.join(dir, "canopy.json");
  try {
    fs.writeFileSync(file, "﻿" + JSON.stringify({ user: "Bo", setupDone: true }));
    assert.equal(createSetup({ file }).view().user, "Bo");
    const broken = '{ "user": "Bo", ';
    fs.writeFileSync(file, broken);
    const s = createSetup({ file });
    assert.equal(s.view().setupDone, false);
    assert.throws(() => s.put({ setupDone: true }), (e) => e.status === 409 && e.message.includes(file));
    assert.equal(fs.readFileSync(file, "utf8"), broken);
    assert.equal(s.view().setupDone, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a failed write leaves the config in memory unchanged", () => {
  const dir = tmp();
  const file = path.join(dir, "blocker", "canopy.json");
  try {
    const s = createSetup({ file });
    fs.writeFileSync(path.dirname(file), ""); // a file where the folder should be makes the write fail
    assert.throws(() => s.put({ user: "Zed" }));
    assert.notEqual(s.view().user, "Zed");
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
    assert.deepEqual(d.engines.find((e) => e.id === "antigravity"), { id: "antigravity", installed: false, version: null, path: null });
    assert.deepEqual(d.vaults, [{ name: "Notes", path: path.join(dir, "Notes") }]);
    assert.equal(d.hooks.installed, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("setup and health routes: read, write, refuse cross-site, map ip to machine", async () => {
  const dir = tmp();
  const setup = createSetup({ file: path.join(dir, "canopy.json") });
  setup.put({ machines: [{ name: "A", local: true }, { name: "B", ip: "127.0.0.1" }] });
  const here = localName();
  const connectors = () => ({ list: async () => [], env: () => ({}), action: async () => ({}) });
  const server = createServer({ dataDir: path.join(dir, "events"), setup, claudeSettings: path.join(dir, "settings.json"), connectors });
  const port = await listen(server);
  const url = (p) => `http://127.0.0.1:${port}${p}`;
  const put = (body, headers = {}) => fetch(url("/api/setup"), { method: "PUT", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  try {
    assert.equal((await (await fetch(url("/api/setup"))).json()).localMachine, here);
    assert.equal((await put({ setupDone: true }, { origin: "http://evil.example" })).status, 403);
    const bad = await put({ machines: [{ name: "A", local: true }, { name: "C" }, { name: "c" }] });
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
    assert.equal(h.machines.find((m) => m.name === here).lastEvent, null);
    assert.deepEqual(h.unknownHosts.map((u) => u.name), ["GHOST"]);

    const d = await (await fetch(url("/api/setup/detect"))).json();
    assert.equal(d.engines.length, 5);
    assert.equal(d.probing, false);
  } finally {
    await close(server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("only loopback and configured machine ips reach the server", async (t) => {
  const lan = Object.values(os.networkInterfaces()).flat().find((i) => i.family === "IPv4" && !i.internal)?.address;
  if (!lan) return t.skip("no LAN address on this machine");
  const dir = tmp();
  const setup = createSetup({ file: path.join(dir, "canopy.json") });
  const server = createServer({ dataDir: path.join(dir, "events"), setup, claudeSettings: path.join(dir, "settings.json") });
  const port = await new Promise((r) => server.listen(0, "0.0.0.0", () => r(server.address().port)));
  const viaLan = () => fetch(`http://${lan}:${port}/healthz`).then((r) => r.status);
  try {
    assert.equal(await viaLan(), 403);
    assert.equal((await fetch(`http://127.0.0.1:${port}/healthz`)).status, 200);
    setup.put({ machines: [{ local: true }, { name: "PEER", ip: lan }] });
    assert.equal(await viaLan(), 200);
  } finally {
    await close(server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("detect reports probing while the engine probe runs", () => {
  const engines = { get: () => ({ hosts: {} }), busy: () => true };
  assert.equal(detect({ engines, local: "BOX", claudeSettings: "none", obsidian: "none" }).probing, true);
});

test("hooksRepair runs install_hooks.py --repair and returns its JSON", async () => {
  const { hooksRepair } = await import("./setup.mjs");
  let seen;
  const run = (py, args, opts, cb) => { seen = [py, args]; cb(null, '{"ok":true,"changed":["x"]}', ""); };
  assert.deepEqual(await hooksRepair({ port: 9000, py: "python3", run }), { ok: true, changed: ["x"] });
  assert.equal(seen[0], "python3");
  assert.deepEqual(seen[1].slice(0, 1).concat(seen[1].slice(2, 5)), ["-I", "--repair", "--url", "http://localhost:9000"]);
  const bad = (py, args, opts, cb) => cb(new Error("boom"), "", "no python");
  assert.deepEqual(await hooksRepair({ run: bad }), { ok: false, error: "no python" });
});

test("hooksRepair writes the settings file hook detection reads when CLAUDE_CONFIG_DIR is set", async () => {
  const { hooksRepair } = await import("./setup.mjs");
  const dir = tmp();
  const before = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = dir;
  try {
    let args;
    await hooksRepair({ run: (py, a, opts, cb) => { args = a; cb(null, '{"ok":true}', ""); } });
    assert.equal(args[args.indexOf("--settings") + 1], detectHooks().settingsPath);
  } finally {
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = before;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("hooksRepair says the installer is missing instead of running python on a path that is not there", async () => {
  const { hooksRepair } = await import("./setup.mjs");
  let ran = false;
  const r = await hooksRepair({ script: path.join(os.tmpdir(), "canopy-no-such-dir", "install_hooks.py"), run: () => { ran = true; } });
  assert.equal(ran, false);
  assert.equal(r.ok, false);
  assert.match(r.error, /hook installer is missing/);
});

test("connectorsDir is kept, survives saves that do not mention it, and clears on null", () => {
  const dir = tmp();
  const file = path.join(dir, "canopy.json");
  try {
    fs.writeFileSync(file, JSON.stringify({ connectorsDir: " /opt/connectors " }));
    const s = createSetup({ file });
    assert.equal(s.get().connectorsDir, "/opt/connectors");
    s.put({ user: "someone" });
    assert.equal(createSetup({ file }).get().connectorsDir, "/opt/connectors");
    assert.throws(() => s.put({ connectorsDir: 5 }), (e) => e.status === 400);
    s.put({ connectorsDir: null });
    assert.equal("connectorsDir" in createSetup({ file }).get(), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a date-only historySince starts at local midnight", () => {
  const since = new Date(applySetup(defaultConfig(), { historySince: "2026-11-01" }).historySince);
  assert.deepEqual([since.getFullYear(), since.getMonth(), since.getDate(), since.getHours(), since.getMinutes()], [2026, 10, 1, 0, 0]);
  assert.equal(applySetup(defaultConfig(), { historySince: "2026-11-01T12:00:00Z" }).historySince, "2026-11-01T12:00:00.000Z");
});

test("machine home is kept when set and dropped when blank", () => {
  const c = defaultConfig();
  const next = applySetup(c, { machines: [{ local: true }, { name: "R", ssh: "me@r", home: " C:/Users/Josh " }, { name: "S", home: " " }] });
  assert.equal(next.machines[1].home, "C:/Users/Josh");
  assert.equal("home" in next.machines[2], false);
});

test("addMachine keeps ip, ssh and home on other machines and ignores a duplicate", () => {
  const dir = tmp();
  const file = path.join(dir, "canopy.json");
  try {
    const s = createSetup({ file });
    s.put({ machines: [{ name: "A", local: true }, { name: "B", ip: "10.0.0.2", ssh: "me@b", home: "/home/me" }] });
    const v = s.addMachine("laptop", "laptop");
    assert.deepEqual(v.machines.map((m) => m.name), [localName(), "B", "LAPTOP"]);
    assert.deepEqual(v.machines[1], { name: "B", label: "B", local: false, ip: "10.0.0.2", ssh: "me@b", home: "/home/me" });
    const again = s.addMachine("Laptop", "x");
    assert.equal(again.machines.length, 3);
    assert.equal(createSetup({ file }).view().machines[1].ssh, "me@b");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("B051: fillRemoteHomes saves a Mac or Linux machine's $HOME and leaves Windows and set homes alone", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-setup-"));
  try {
    const s = createSetup({ file: path.join(dir, "canopy.json") });
    s.put({ machines: [{ name: "A", local: true }, { name: "MAC", ssh: "me@mac" }, { name: "WIN", ssh: "me@win" }, { name: "SET", ssh: "me@set", home: "/Users/kept" }, { name: "NOSSH" }] });
    const asked = [];
    const replies = { "me@mac": "/Users/me\n", "me@win": "$HOME\r\n" };
    assert.equal(await fillRemoteHomes(s, async (args) => { asked.push(args.at(-2)); return replies[args.at(-2)] ?? ""; }), true);
    assert.deepEqual(asked.sort(), ["me@mac", "me@win"]);
    const by = Object.fromEntries(createSetup({ file: path.join(dir, "canopy.json") }).get().machines.map((m) => [m.name, m.home]));
    assert.deepEqual([by.MAC, by.WIN, by.SET, by.NOSSH], ["/Users/me", undefined, "/Users/kept", undefined]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("applySetup ignores the old themeDir key", () => {
  assert.equal(applySetup(defaultConfig(), { themeDir: "/packs/maven" }).themeDir, undefined);
});

test("put preserves unknown keys in canopy.json", () => {
  const dir = tmp();
  try {
    const file = path.join(dir, "canopy.json");
    fs.writeFileSync(file, JSON.stringify({ user: "a", futureKey: { x: 1 } }));
    createSetup({ file }).put({ user: "b" });
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(saved.user, "b");
    assert.deepEqual(saved.futureKey, { x: 1 });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("integrations: plain objects of plain values, size capped, kept across a reload", () => {
  const c = defaultConfig();
  const ok = { zen: { subdomain: "acme", redirectPort: 53682, extra: true } };
  assert.deepEqual(applySetup(c, { integrations: ok }).integrations, ok);
  for (const bad of [null, [], "x", { zen: "x" }, { zen: [] }, { zen: { a: {} } }, { zen: { a: null } }, { zen: { a: "x".repeat(20_001) } }]) {
    assert.throws(() => applySetup(c, { integrations: bad }), (e) => e.status === 400, JSON.stringify(bad).slice(0, 40));
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "setup-int-scratch-"));
  const file = path.join(dir, "canopy.json");
  createSetup({ file }).put({ integrations: ok });
  assert.deepEqual(createSetup({ file }).get().integrations, ok);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("integrations merge per connector, so one form keeps the other connectors and unshown keys", () => {
  let c = applySetup(defaultConfig(), { integrations: { zen: { subdomain: "acme", gmailQuery: "x" }, g: { clientId: "a" } } });
  c = applySetup(c, { integrations: { zen: { subdomain: "beta", redirectPort: 1234 } } });
  assert.deepEqual(c.integrations, { zen: { subdomain: "beta", gmailQuery: "x", redirectPort: 1234 }, g: { clientId: "a" } });
});
