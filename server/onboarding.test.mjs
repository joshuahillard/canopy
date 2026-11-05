import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "./server.mjs";
import { makePlatform } from "./platform.mjs";
import { detect, detectStorage, localName } from "./setup.mjs";
import { scaffoldPlan, scaffoldPrompt, writeScaffold } from "./vault.mjs";
import { parseBoard } from "./board.mjs";

const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-claude.mjs");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "onboard-"));
const byId = (list) => Object.fromEntries(list.map((x) => [x.id, x]));

test("detectStorage on Windows", () => {
  const plat = makePlatform({ platform: "win32", home: "C:\\Users\\a" });
  const have = new Set(["G:/My Drive", "D:\\OD", "C:\\Users\\a\\Dropbox", "C:\\Users\\a\\Documents"]);
  const s = byId(detectStorage({ plat, env: { OneDrive: "D:\\OD" }, exists: (p) => have.has(p) }));
  assert.deepEqual(s.gdrive, { id: "gdrive", label: "Google Drive", path: "G:/My Drive", found: true });
  assert.equal(s.onedrive.path, "D:\\OD");
  assert.equal(s.dropbox.found, true);
  assert.equal(s.icloud.found, false);
  assert.equal(s.icloud.path, "C:\\Users\\a\\iCloudDrive");
  assert.equal(s.local.label, "Documents");
  assert.equal(detectStorage({ plat, env: {}, exists: () => false }).length, 5);
});

test("detectStorage on macOS scans CloudStorage", () => {
  const plat = makePlatform({ platform: "darwin", home: "/Users/a" });
  const cloud = "/Users/a/Library/CloudStorage";
  const have = new Set(["/Users/a/Library/Mobile Documents/com~apple~CloudDocs", `${cloud}/GoogleDrive-x@y.com/My Drive`, `${cloud}/OneDrive-Work`]);
  const readdir = (d) => { if (d === cloud) return ["Dropbox-Old", "GoogleDrive-x@y.com", "OneDrive-Work"]; throw new Error("nope"); };
  const s = byId(detectStorage({ plat, env: {}, exists: (p) => have.has(p), readdir }));
  assert.equal(s.icloud.found, true);
  assert.equal(s.gdrive.path, `${cloud}/GoogleDrive-x@y.com/My Drive`);
  assert.equal(s.onedrive.path, `${cloud}/OneDrive-Work`);
  assert.equal(s.dropbox.found, false);
  assert.equal(s.dropbox.path, `${cloud}/Dropbox`);
  assert.equal(s.local.path, "/Users/a/Documents");
});

test("detect preselects the first Obsidian vault, else storage", () => {
  const dir = tmp();
  try {
    const cfg = path.join(dir, "obsidian.json");
    fs.writeFileSync(cfg, JSON.stringify({ vaults: { a: { path: path.join(dir, "Vault") } } }));
    const d = detect({ obsidian: cfg, claudeSettings: path.join(dir, "none.json") });
    assert.deepEqual(d.preselect, { id: "obsidian", path: path.join(dir, "Vault") });
    assert.equal(d.storage.length, 5);
    const none = detect({ obsidian: path.join(dir, "missing.json"), claudeSettings: path.join(dir, "none.json") });
    assert.notEqual(none.preselect?.id, "obsidian");
    assert.equal(typeof none.preselect.id, "string");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("scaffoldPlan shapes", () => {
  const root = path.resolve(tmp());
  try {
    const a = scaffoldPlan({ id: "obsidian", path: root });
    assert.equal(a.vault.path, root);
    assert.equal(a.vault.boardsFolder, "Canopy/Boards");
    assert.equal(a.vault.notesFolder, "Canopy/Chats");
    assert.ok(a.dirs.includes("Canopy/Chats"));
    assert.deepEqual(a.files.map((f) => f.rel), ["Canopy/Boards/Getting Started.md", "Canopy/README.md"]);
    assert.equal(scaffoldPlan({ id: "folder", path: root }).vault.path, root);
    const b = scaffoldPlan({ id: "dropbox", path: root });
    assert.equal(b.vault.path, path.join(root, "Canopy"));
    assert.equal(b.vault.boardsFolder, "Boards");
    assert.equal(b.vault.defaultBoard, "Boards/Getting Started.md");
    assert.deepEqual(b.files.map((f) => f.rel), ["Boards/Getting Started.md", "README.md"]);
    for (const f of b.files) assert.match(f.text, /^---\ntitle: .+\naliases: \[.+\]\n/);
    assert.match(scaffoldPrompt(b), /Getting Started\.md[\s\S]*Done/);
    for (const bad of [{ id: "icloud", path: "rel/path" }, { id: "nope", path: root }, {}]) {
      assert.throws(() => scaffoldPlan(bad), (e) => e.status === 400);
    }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("starter board parses as three lists and writeScaffold never overwrites", () => {
  const root = path.resolve(tmp());
  try {
    const plan = scaffoldPlan({ id: "local", path: root });
    const board = parseBoard(plan.files[0].text);
    assert.deepEqual(board.lists.map((l) => [l.title, l.cards.length]), [["To do", 3], ["Doing", 0], ["Done", 0]]);
    assert.deepEqual(writeScaffold(plan), ["Boards/Getting Started.md", "README.md"]);
    const readme = path.join(plan.vault.path, "README.md");
    fs.writeFileSync(readme, "mine");
    assert.deepEqual(writeScaffold(plan), []);
    assert.equal(fs.readFileSync(readme, "utf8"), "mine");
    assert.ok(fs.statSync(path.join(plan.vault.path, "Chats")).isDirectory());
    const evil = { ...plan, files: [{ rel: "../escape.md", text: "x" }] };
    assert.throws(() => writeScaffold(evil), (e) => e.status === 400);
    assert.equal(fs.existsSync(path.join(plan.vault.path, "..", "escape.md")), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

async function withServer(engines, fn) {
  const root = tmp();
  const server = createServer({ dataDir: path.join(root, "data"), sessionsDir: path.join(root, "sessions"), claudeCommand: [process.execPath, FAKE], engines });
  const port = await new Promise((r) => server.listen(0, "127.0.0.1", () => r(server.address().port)));
  const post = async (body) => {
    const r = await fetch(`http://127.0.0.1:${port}/api/setup/scaffold`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  try { await fn({ post, root, server }); } finally {
    server.closeClients(); server.closeAllConnections();
    await new Promise((r) => server.close(r));
    await server.sessions.shutdown();
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("scaffold route writes the two files itself and starts no agent even when Claude is installed", async () => {
  const engines = { get: () => ({ hosts: { [localName()]: { engines: { claude: { version: "1", path: "claude" } } } } }), refresh: async () => {}, busy: () => false };
  await withServer(engines, async ({ post, root, server }) => {
    const target = path.join(root, "cloud");
    const r = await post({ choice: { id: "dropbox", path: target } });
    assert.equal(r.status, 200);
    assert.equal(r.body.sessionId, null);
    assert.equal(r.body.vault.path, path.join(target, "Canopy"));
    assert.deepEqual(r.body.wrote, ["Boards/Getting Started.md", "README.md"]);
    assert.ok(fs.existsSync(path.join(r.body.vault.path, "Boards", "Getting Started.md")));
    assert.equal(Object.keys(server.sessions.list?.() ?? {}).length, 0);
    const bad = await post({ choice: { id: "dropbox", path: "relative" } });
    assert.equal(bad.status, 400);
  });
});

test("scaffold route writes files itself on fallback or without Claude", async () => {
  const none = { get: () => ({ hosts: {} }), refresh: async () => {}, busy: () => false };
  await withServer(none, async ({ post, root }) => {
    const r = await post({ choice: { id: "folder", path: path.join(root, "v") } });
    assert.equal(r.body.sessionId, null);
    assert.deepEqual(r.body.wrote, ["Canopy/Boards/Getting Started.md", "Canopy/README.md"]);
    assert.ok(fs.existsSync(path.join(root, "v", "Canopy", "Boards", "Getting Started.md")));
  });
  await withServer(undefined, async ({ post, root }) => {
    const target = path.join(root, "docs");
    const r = await post({ choice: { id: "local", path: target }, fallback: true });
    assert.equal(r.body.sessionId, null);
    assert.equal(r.body.wrote.length, 2);
    const again = await post({ choice: { id: "local", path: target }, fallback: true });
    assert.deepEqual(again.body.wrote, []);
  });
});
