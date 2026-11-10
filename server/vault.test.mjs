import test, { mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { createVault, scaffoldPlan, writeScaffold } from "./vault.mjs";
import { writeAtomic } from "./jsonFile.mjs";
import { sha1 } from "./board.mjs";

const root = fs.mkdtempSync(path.join(os.tmpdir(), "vault-test-"));
const vaultDir = path.join(root, "Vault");
const write = (rel, text) => { const f = path.join(vaultDir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };

write(".obsidian/app.json", "{}");
write(".obsidian/secret.md", "deploy secret");
write("Notes/Deploy Guide.md", "---\ntitle: Deploy Guide\naliases: [Ship It]\n---\nHow to ship.");
write("Notes/Random.md", "Talks about the deploy guide in the body only.");
write("Notes/Chat Log.md", "See [chat](http://x/?chat=" + encodeURIComponent("proj/abc") + ") and sess-123.");
write("Canopy/Boards/Auto/proj.md", "---\nkanban-plugin: basic\n---\n\n## Backlog\n\n- [ ] [Chat](http://x/?chat=" + encodeURIComponent("proj/abc") + ")\n");
write("Boards/Old.md", "---\nkanban-plugin: basic\n---\n\n## A\n\n- [ ] one\n\n");
write("Notes/Ruled Board.md", "---\r\nkanban-plugin: basic\r\n---\r\n\r\n***\r\n\r\n## Doing\r\n\r\n## Done\r\n\r\n\r\n***\r\n\r\n## Archive\r\n\r\n- [x] gone\r\n");

const vault = createVault({ configFile: path.join(root, "cfg", "vault.json"), obsidianConfig: path.join(root, "obsidian.json") });
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://x");
  if (!(await vault.route(req, res, url))) { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;

const call = async (method, p, body, headers = {}) => {
  const r = await fetch(base + p, { method, headers: { "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};

test.after(() => { server.close(); fs.rmSync(root, { recursive: true, force: true }); });

test("no vault gives 409 except config routes", async () => {
  assert.equal((await call("GET", "/api/vault")).body.path, null);
  assert.deepEqual((await call("GET", "/api/vault/known")).body, { vaults: [] });
  const r = await call("GET", "/api/boards");
  assert.equal(r.status, 409);
  assert.equal(r.body.error, "No vault linked. Pick one in Settings.");
  assert.equal((await call("GET", "/api/vault/search?q=x")).status, 409);
});

test("unrelated paths fall through", async () => {
  const r = await fetch(base + "/api/other");
  assert.equal(r.status, 404);
});

test("cross-site POST is 403", async () => {
  const r = await call("POST", "/api/vault/note", { path: "a.md", content: "x" }, { origin: "http://evil.example" });
  assert.equal(r.status, 403);
});

test("link vault, bad path 400, bad folder 400", async () => {
  assert.equal((await call("PUT", "/api/vault", { path: path.join(root, "nope") })).status, 400);
  assert.equal((await call("PUT", "/api/vault", { notesFolder: "../x" })).status, 400);
  const r = await call("PUT", "/api/vault", { path: vaultDir, boardsFolder: "Boards" });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.name, "Vault");
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, "cfg", "vault.json"), "utf8")).path, vaultDir);
});

test("known vaults read obsidian.json", async () => {
  fs.writeFileSync(path.join(root, "obsidian.json"), JSON.stringify({ vaults: { a: { path: vaultDir, ts: 1, open: true } } }));
  assert.deepEqual((await call("GET", "/api/vault/known")).body.vaults, [{ path: vaultDir, name: "Vault", open: true }]);
});

test("search ranks title over body and skips .obsidian", async () => {
  const r = await call("GET", "/api/vault/search?q=deploy%20guide");
  assert.deepEqual(r.body.results.map((x) => x.path), ["Notes/Deploy Guide.md", "Notes/Random.md"]);
  assert.equal(r.body.results[0].title, "Deploy Guide");
  assert.match(r.body.results[1].snippet, /deploy guide/);
  assert.equal((await call("GET", "/api/vault/search?q=ship%20it")).body.results[0].path, "Notes/Deploy Guide.md");
  assert.equal((await call("GET", "/api/vault/search?q=secret")).body.results.length, 0);
  assert.ok((await call("GET", "/api/vault/search?q=")).body.results.length >= 4);
});

test("search marks a Kanban board and names its lists instead of raw markdown", async () => {
  const [hit] = (await call("GET", "/api/vault/search?q=old")).body.results;
  assert.deepEqual(hit, { ...hit, path: "Boards/Old.md", kanban: true, snippet: "Kanban board: A" });
  assert.equal((await call("GET", "/api/vault/search?q=deploy%20guide")).body.results[0].kanban, undefined);
  // A rule before the first list and the archive are not lists.
  assert.equal((await call("GET", "/api/vault/search?q=ruled")).body.results[0].snippet, "Kanban board: Doing, Done");
});

test("mentions match key link and session id", async () => {
  assert.deepEqual((await call("GET", "/api/vault/mentions?key=proj%2Fabc")).body.notes.map((n) => n.path), ["Notes/Chat Log.md"]);
  assert.deepEqual((await call("GET", "/api/vault/mentions?key=zzz&id=sess-123")).body.notes.map((n) => n.path), ["Notes/Chat Log.md"]);
  assert.deepEqual((await call("GET", "/api/vault/mentions?key=zzz")).body.notes, []);
});

test("note write 201, 409, then overwrite 200", async () => {
  const body = { path: "Canopy/Chats/New.md", content: "hello" };
  assert.deepEqual((await call("POST", "/api/vault/note", body)).body, { path: body.path, created: true });
  assert.equal((await call("POST", "/api/vault/note", body)).status, 409);
  const r = await call("POST", "/api/vault/note", { ...body, content: "again", overwrite: true });
  assert.equal(r.status, 200);
  assert.equal(r.body.created, false);
  assert.equal(fs.readFileSync(path.join(vaultDir, body.path), "utf8"), "again");
});

test("path traversal is rejected", async () => {
  for (const p of ["../escape.md", "Notes/../../escape.md", path.join(root, "abs.md"), "/etc/x.md", ".obsidian/x.md", ".Obsidian/x.md", "a/.OBSIDIAN/x.md", "a/.obsidian/x.md", "Notes/x.txt"]) {
    const r = await call("POST", "/api/vault/note", { path: p, content: "x" });
    assert.equal(r.status, 400, p);
  }
  assert.equal(fs.existsSync(path.join(root, "escape.md")), false);
  assert.equal((await call("GET", "/api/boards/file?path=" + encodeURIComponent("../x.md"))).status, 400);
});

test("boards: list, create, get, stale put 409, put", async () => {
  const c = await call("POST", "/api/boards", { title: "Lane" });
  assert.equal(c.status, 201);
  assert.equal(c.body.path, "Boards/Lane.md");
  assert.deepEqual(c.body.board.lists.map((l) => [l.title, l.complete]), [["Backlog", false], ["Doing", false], ["Review", false], ["Done", true]]);
  assert.equal((await call("POST", "/api/boards", { title: "Lane" })).status, 409);

  const list = (await call("GET", "/api/boards")).body.boards;
  assert.deepEqual(list.map((b) => b.path).sort(), ["Boards/Lane.md", "Boards/Old.md", "Canopy/Boards/Auto/proj.md", "Notes/Ruled Board.md"]);
  assert.equal(list.find((b) => b.path === "Boards/Old.md").cards, 1);

  assert.equal((await call("GET", "/api/boards/file?path=Notes/Random.md")).status, 400);
  assert.equal((await call("GET", "/api/boards/file?path=Boards/Missing.md")).status, 404);

  const g = await call("GET", "/api/boards/file?path=Boards/Lane.md");
  const board = g.body.board;
  board.lists[0].cards.push({ id: "x", text: "new card", checked: false });
  const ok = await call("PUT", "/api/boards/file?path=Boards/Lane.md", { version: g.body.version, board });
  assert.equal(ok.status, 200);
  assert.notEqual(ok.body.version, g.body.version);
  assert.equal(ok.body.board.lists[0].cards[0].text, "new card");

  const stale = await call("PUT", "/api/boards/file?path=Boards/Lane.md", { version: g.body.version, board });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.current.version, ok.body.version);
});

test("junction inside the vault cannot reach outside", async () => {
  const outside = path.join(root, "Outside");
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(outside, "b.md"), "---\nkanban-plugin: basic\n---\n\n## A\n");
  fs.symlinkSync(outside, path.join(vaultDir, "Link"), "junction");
  assert.equal((await call("PUT", "/api/vault", { path: vaultDir })).status, 200);
  assert.equal((await call("POST", "/api/vault/note", { path: "Link/evil.md", content: "x" })).status, 400);
  assert.equal((await call("POST", "/api/vault/note", { path: "Link/sub/evil.md", content: "x" })).status, 400);
  assert.equal(fs.existsSync(path.join(outside, "evil.md")) || fs.existsSync(path.join(outside, "sub")), false);
  assert.equal((await call("GET", "/api/boards/file?path=Link/b.md")).status, 400);
});

test("writeAtomic refuses when the file changed before rename", () => {
  const f = path.join(root, "race.md");
  fs.writeFileSync(f, "old");
  const v = sha1(Buffer.from("old"));
  fs.writeFileSync(f, "obsidian edit");
  assert.equal(writeAtomic(f, "mine", v), false);
  assert.equal(fs.readFileSync(f, "utf8"), "obsidian edit");
  assert.equal(fs.readdirSync(root).some((n) => n.endsWith(".tmp")), false);
  assert.equal(writeAtomic(f, "mine", sha1(Buffer.from("obsidian edit"))), true);
  assert.equal(fs.readFileSync(f, "utf8"), "mine");
});

test("writeAtomic leaves no temp file when the rename fails", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-rename-"));
  try {
    fs.mkdirSync(path.join(d, "taken"));
    assert.throws(() => writeAtomic(path.join(d, "taken"), "x"));
    assert.deepEqual(fs.readdirSync(d), ["taken"]);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test("writeAtomic re-checks the version before each rename retry", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-retry-"));
  const f = path.join(d, "b.md");
  fs.writeFileSync(f, "old");
  const real = fs.renameSync;
  let calls = 0;
  const m = mock.method(fs, "renameSync", (a, b) => {
    if (calls++ === 0) { fs.writeFileSync(f, "editor save"); throw Object.assign(new Error("busy"), { code: "EBUSY" }); }
    return real(a, b);
  });
  try {
    assert.equal(writeAtomic(f, "mine", sha1(Buffer.from("old"))), false);
    assert.equal(fs.readFileSync(f, "utf8"), "editor save");
    assert.deepEqual(fs.readdirSync(d), ["b.md"]);
  } finally { m.mock.restore(); fs.rmSync(d, { recursive: true, force: true }); }
});

test("writeScaffold refuses a folder that is a junction to outside the root", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-scaf-"));
  try {
    const vroot = path.join(d, "vault"), outside = path.join(d, "outside");
    fs.mkdirSync(vroot); fs.mkdirSync(outside);
    fs.symlinkSync(outside, path.join(vroot, "Canopy"), "junction");
    const plan = scaffoldPlan({ id: "folder", path: vroot });
    assert.throws(() => writeScaffold(plan), (e) => e.status === 400);
    assert.deepEqual(fs.readdirSync(outside), []);
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test("scaffoldPlan rejects a Windows absolute path on other systems", { skip: process.platform === "win32" }, () => {
  assert.throws(() => scaffoldPlan({ id: "folder", path: String.raw`C:\x` }), (e) => e.status === 400);
});

test("B125 B144: the vault is walked once per TTL and a rebuild reads only changed notes", async () => {
  await call("GET", "/api/vault/search?q=deploy");
  const dirs = mock.method(fs, "readdirSync");
  const reads = mock.method(fs, "readFileSync");
  try {
    await call("GET", "/api/boards");
    await call("GET", "/api/boards");
    await call("GET", "/api/vault/mentions?key=proj%2Fabc");
    assert.equal(dirs.mock.callCount(), 0);
    await call("POST", "/api/vault/note", { path: "Notes/Fresh.md", content: "fresh text" });
    reads.mock.resetCalls();
    assert.deepEqual((await call("GET", "/api/vault/search?q=fresh")).body.results.map((n) => n.path), ["Notes/Fresh.md"]);
    assert.equal(reads.mock.calls.filter((c) => String(c.arguments[0]).endsWith(".md")).length, 1);
  } finally { dirs.mock.restore(); reads.mock.restore(); }
});

test("a pull write conflict retries its started chat instead of starting another", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-pull-conflict-"));
  try {
    const vroot = path.join(dir, "vault"), file = path.join(vroot, "Canopy", "Boards", "Auto", "Demo.md");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const original = "---\nkanban-plugin: basic\ncanopy-auto: project\ncanopy-auto-v: 2\n---\n\n## Next\n\n- [ ] Run only once\n\n## Doing\n";
    fs.writeFileSync(file, original);
    const configFile = path.join(dir, "vault.json");
    fs.writeFileSync(configFile, JSON.stringify({ path: vroot, autoBoards: { enabled: true } }));
    const v = createVault({ configFile });
    let calls = 0;
    v.setAutoSource(() => ({ state: { sessions: {} }, titles: {}, visible: () => true, origin: "http://localhost", pull: {
      sessions: () => [], start: () => { calls++; if (calls === 1) fs.appendFileSync(file, "\nObsidian edit\n"); return `s${calls}`; },
    } }));
    v.autoSync();
    v.autoSync();
    assert.equal(calls, 1);
    assert.match(fs.readFileSync(file, "utf8"), /chat=live%3As1/);
    assert.match(fs.readFileSync(file, "utf8"), /Obsidian edit/);
    fs.writeFileSync(file, original);
    v.autoSync();
    assert.equal(calls, 2, "a later card with the same prompt may start after a successful save");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// chmod 0 does not block reads on Windows, and root reads anything.
test("a vault folder that exists but cannot be read reports ok false with the reason", { skip: process.platform === "win32" || process.getuid?.() === 0 }, async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "vault-noread-"));
  const locked = path.join(d, "Locked");
  fs.mkdirSync(locked);
  fs.writeFileSync(path.join(d, "vault.json"), JSON.stringify({ path: locked }));
  fs.chmodSync(locked, 0o000);
  const v = createVault({ configFile: path.join(d, "vault.json") });
  const srv = http.createServer(async (req, res) => { if (!(await v.route(req, res, new URL(req.url, "http://x")))) { res.writeHead(404); res.end(); } });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  try {
    const out = await (await fetch(`http://127.0.0.1:${srv.address().port}/api/vault`)).json();
    assert.equal(out.ok, false);
    assert.match(out.error, /cannot read the vault folder \(EACCES\)/);
  } finally { srv.close(); fs.chmodSync(locked, 0o700); fs.rmSync(d, { recursive: true, force: true }); }
});
