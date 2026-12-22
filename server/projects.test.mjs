import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { cleanFolder, createProjects, machineHome, mapHome, editorExe, importMonocode, sniffImage } from "./projects.mjs";
import { makePlatform } from "./platform.mjs";

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
const machines = [{ name: "MAIN-PC", label: "main", local: true }, { name: "STREAM-PC", label: "stream", local: false, ssh: "josh@stream-pc" }];

async function rig(opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "projects-test-"));
  const launched = [];
  const api = createProjects({ file: path.join(dir, "projects.json"), setup: { get: () => ({ machines }) }, launch: (k, f) => launched.push([k, f]), ...opts });
  const server = http.createServer(async (req, res) => { if (!(await api.route(req, res, new URL(req.url, "http://x")))) { res.writeHead(404); res.end(); } });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (p, init = {}) => fetch(base + p, init);
  return { dir, api, call, launched, close: () => { server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
const put = (r, body, headers) => r.call("/api/projects", { method: "PUT", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

test("seeds one project per machine with friendly names", async () => {
  const r = await rig();
  const v = await (await r.call("/api/projects")).json();
  assert.deepEqual(v.projects.map((p) => p.name), ["Main-PC", "Stream-PC"]);
  assert.equal(v.projects[0].isLocal, true);
  assert.equal(v.projects[1].folder, "C:\\Users\\josh\\Documents");
  r.close();
});

test("rename, color, pin, archive persist", async () => {
  const r = await rig();
  const res = await put(r, { id: "STREAM-PC", name: "Stage", color: "#12ab34", pinned: true, archived: true });
  assert.equal(res.status, 200);
  const again = createProjects({ file: path.join(r.dir, "projects.json"), setup: { get: () => ({ machines }) } }).view();
  const p = again.projects.find((x) => x.id === "STREAM-PC");
  assert.deepEqual([p.name, p.color, p.pinned, p.archived], ["Stage", "#12ab34", true, true]);
  r.close();
});

test("cross-site PUT, upload and launch get 403", async () => {
  const r = await rig();
  const server = http.createServer(async (req, res) => {
    req.headers.origin = "http://evil.example";
    await r.api.route(req, res, new URL(req.url, "http://x"));
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  const send = (p, init) => fetch(base + p, init);
  assert.equal((await send("/api/projects", { method: "PUT", body: JSON.stringify({ id: "MAIN-PC", name: "x" }) })).status, 403);
  assert.equal((await send("/api/projects/MAIN-PC/logo", { method: "PUT", body: PNG })).status, 403);
  assert.equal((await send("/api/projects/MAIN-PC/reveal", { method: "POST" })).status, 403);
  server.closeAllConnections(); server.close();
  r.close();
});

test("logo: png accepted and served with a fixed type; svg, renamed text and oversize rejected", async () => {
  const r = await rig();
  assert.equal((await r.call("/api/projects/MAIN-PC/logo", { method: "PUT", headers: { "content-type": "image/svg+xml" }, body: "<svg xmlns='http://www.w3.org/2000/svg'/>" })).status, 415);
  assert.equal((await r.call("/api/projects/MAIN-PC/logo", { method: "PUT", headers: { "content-type": "image/png" }, body: "just text.png" })).status, 415);
  assert.equal((await r.call("/api/projects/MAIN-PC/logo", { method: "PUT", body: Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]) })).status, 413);
  const ok = await r.call("/api/projects/MAIN-PC/logo", { method: "PUT", headers: { "content-type": "text/html" }, body: PNG });
  assert.equal(ok.status, 200);
  const got = await r.call("/api/projects/MAIN-PC/logo");
  assert.equal(got.headers.get("content-type"), "image/png");
  assert.equal(got.headers.get("x-content-type-options"), "nosniff");
  assert.deepEqual(fs.readdirSync(path.join(r.dir, "project-logos")), ["MAIN-PC.png"]);
  r.close();
});

test("logo path traversal in the id is ignored", async () => {
  const r = await rig();
  const res = await r.call("/api/projects/" + encodeURIComponent("..\\..\\evil") + "/logo", { method: "PUT", body: PNG });
  assert.equal(res.status, 404);
  assert.equal(fs.existsSync(path.join(r.dir, "project-logos")), false);
  r.close();
});

test("folder: missing local folder rejected, existing accepted", async () => {
  const r = await rig();
  assert.equal((await put(r, { id: "MAIN-PC", folder: path.join(r.dir, "nope") })).status, 400);
  assert.equal((await put(r, { id: "MAIN-PC", folder: r.dir })).status, 200);
  assert.equal((await put(r, { id: "MAIN-PC", folder: "relative/path" })).status, 400);
  r.close();
});

test("folder: remote path is type-checked, shell characters rejected", async () => {
  const r = await rig();
  assert.equal((await put(r, { id: "STREAM-PC", folder: "C:\\Users\\Josh\\Documents\\Library Nook" })).status, 200);
  assert.equal((await put(r, { id: "STREAM-PC", folder: 'C:\\x"; calc; "' })).status, 400);
  for (const bad of ["C:\\a`b", "C:\\a$b", "C:\\a&b", "C:\\a|b", "C:\\a<b", "C:\\a%b", "C:\\a(b)", "C:\\a\nb", "C:\\a'b", "C:\\a^b", "C:\\a!b"]) {
    assert.equal((await put(r, { id: "STREAM-PC", folder: bad })).status, 400, bad);
  }
  assert.equal((await put(r, { id: "STREAM-PC", folder: "C:\\" + "a".repeat(260) })).status, 400);
  assert.equal((await put(r, { id: "STREAM-PC", folder: 5 })).status, 400);
  r.close();
});

test("PUT type-checks every field", async () => {
  const r = await rig();
  for (const body of [{ id: "MAIN-PC", name: 5 }, { id: "MAIN-PC", name: "" }, { id: "MAIN-PC", color: "chartreuse" }, { id: "MAIN-PC", pinned: "yes" }, { id: "MAIN-PC", host: "X" }, { id: "MAIN-PC", logo: "a.png" }, { name: "x" }]) {
    assert.equal((await put(r, body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await put(r, { id: "NOPE", name: "x" })).status, 404);
  r.close();
});

test("delete hides the entry and leaves the folder alone; launch only for this PC", async () => {
  const r = await rig();
  const marker = path.join(r.dir, "keep.txt");
  fs.writeFileSync(marker, "x");
  await put(r, { id: "MAIN-PC", folder: r.dir });
  assert.equal((await r.call("/api/projects/MAIN-PC/reveal", { method: "POST" })).status, 200);
  assert.deepEqual(r.launched, [["reveal", r.dir]]);
  assert.equal((await r.call("/api/projects/STREAM-PC/reveal", { method: "POST" })).status, 409);
  await put(r, { id: "MAIN-PC", deleted: true });
  const v = await (await r.call("/api/projects")).json();
  assert.deepEqual(v.projects.map((p) => p.id), ["STREAM-PC"]);
  assert.equal(fs.existsSync(marker), true);
  r.close();
});

test("sniffImage knows png, jpeg, webp only", () => {
  assert.equal(sniffImage(PNG), "png");
  assert.equal(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), "jpg");
  assert.equal(sniffImage(Buffer.from("RIFF\0\0\0\0WEBPVP8 ")), "webp");
  assert.equal(sniffImage(Buffer.from("<svg")), null);
});

test("cleanFolder rejects a leading-slash local path on win32 and accepts a real directory", { skip: process.platform !== "win32" }, () => {
  assert.throws(() => cleanFolder("/Windows", true), { status: 400 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "projects-clean-"));
  assert.equal(cleanFolder(dir, true), dir);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("MonoCode import reads names, ssh and last folders, never the token, and removes its copy", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "projects-mono-"));
  const store = path.join(dir, "leveldb");
  fs.mkdirSync(store);
  fs.writeFileSync(path.join(dir, "remote.json"), JSON.stringify([{ id: "a", name: "STREAM-PC", environmentId: "env1", token: "SECRET", ssh: { target: "josh@stream-pc" } }]));
  const list = JSON.stringify([{ path: "remote://env1/C:/Users/Josh/Documents/Library Nook", openedAt: 2 }, { path: "C:/Users/joshb/Documents/Library Nook", openedAt: 1 }]);
  fs.writeFileSync(path.join(store, "000007.log"), Buffer.concat([Buffer.from("junk\0monocode.recentProjects\x01"), Buffer.from(list)]));
  const count = () => fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith("projects-import-")).length;
  const before = count();
  const out = importMonocode({ machines, remoteFile: path.join(dir, "remote.json"), storageDir: store });
  assert.equal(out.source, "monocode");
  assert.deepEqual(out.entries, [{ host: "STREAM-PC", folder: "C:/Users/Josh/Documents/Library Nook" }, { host: "MAIN-PC", folder: "C:/Users/joshb/Documents/Library Nook" }]);
  assert.doesNotMatch(JSON.stringify(out), /SECRET/);
  assert.equal(count(), before);
  assert.equal(importMonocode({ machines, remoteFile: path.join(dir, "none"), storageDir: path.join(dir, "none") }).source, "defaults");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("MonoCode import with no paths reads only CANOPY_MONOCODE_DIR", () => {
  const dir = process.env.CANOPY_MONOCODE_DIR;
  assert.equal(importMonocode({ machines }).source, "defaults");
  const store = path.join(dir, "EBWebView", "Default", "Local Storage", "leveldb");
  fs.mkdirSync(store, { recursive: true });
  const list = JSON.stringify([{ path: "C:/Scratch/only-here", openedAt: 1 }]);
  fs.writeFileSync(path.join(store, "000001.log"), Buffer.concat([Buffer.from("monocode.recentProjects"), Buffer.from(list)]));
  try {
    assert.deepEqual(importMonocode({ machines }).entries, [{ host: "MAIN-PC", folder: "C:/Scratch/only-here" }]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

const post = (r, body, headers) => r.call("/api/projects", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

test("POST creates a project on a configured machine and lists it after the machine's own", async () => {
  const r = await rig();
  const local = fs.mkdtempSync(path.join(os.tmpdir(), "projects-new-"));
  const res = await post(r, { name: " Side quest ", host: "MAIN-PC", folder: local, color: "teal" });
  assert.equal(res.status, 200);
  const v = await res.json();
  const made = v.projects.find((p) => p.name === "Side quest");
  assert.match(made.id, /^p-[0-9a-f]{8}$/);
  assert.deepEqual([made.host, made.folder, made.color, made.isLocal], ["MAIN-PC", local, "teal", true]);
  assert.equal(v.projects.length, 3);
  const remote = await (await post(r, { name: "Stage", host: "STREAM-PC", folder: "C:/Users/josh/code" })).json();
  assert.equal(remote.projects.find((p) => p.name === "Stage").color, null);
  const again = createProjects({ file: path.join(r.dir, "projects.json"), setup: { get: () => ({ machines }) } }).view();
  assert.equal(again.projects.length, 4);
  fs.rmSync(local, { recursive: true, force: true });
  r.close();
});

test("POST validates like an edit: host, name, folder, color and unknown fields", async () => {
  const r = await rig();
  const ok = fs.mkdtempSync(path.join(os.tmpdir(), "projects-new-"));
  const bad = async (body) => { const res = await post(r, body); assert.equal(res.status, 400, JSON.stringify(body)); };
  await bad({ name: "x", host: "NOPE-PC", folder: ok });
  await bad({ name: "", host: "MAIN-PC", folder: ok });
  await bad({ name: "x".repeat(61), host: "MAIN-PC", folder: ok });
  await bad({ name: "x", host: "MAIN-PC" });
  await bad({ name: "x", host: "MAIN-PC", folder: path.join(ok, "missing") });
  await bad({ name: "x", host: "MAIN-PC", folder: "relative/dir" });
  await bad({ name: "x", host: "MAIN-PC", folder: ok, color: "chartreuse" });
  await bad({ name: "x", host: "MAIN-PC", folder: ok, pinned: true });
  for (const c of ['"', "'", "`", "$", ";", "&", "|", "<", ">", "^", "%", "!", "(", ")", "\n"]) await bad({ name: "x", host: "STREAM-PC", folder: `C:/a${c}b` });
  await bad({ name: "x", host: "STREAM-PC", folder: "C:/" + "a".repeat(260) });
  assert.equal((await (await r.call("/api/projects")).json()).projects.length, 2);
  fs.rmSync(ok, { recursive: true, force: true });
  r.close();
});

test("cross-site POST gets 403 and creates nothing", async () => {
  const r = await rig();
  const res = await post(r, { name: "x", host: "STREAM-PC", folder: "C:/x" }, { origin: "http://evil.example" });
  assert.equal(res.status, 403);
  assert.equal((await (await r.call("/api/projects")).json()).projects.length, 2);
  r.close();
});

test("POSIX absolute paths are accepted on Linux and Mac, drive letters only required on Windows", async () => {
  const { makePlatform } = await import("./platform.mjs");
  const linux = makePlatform({ platform: "linux", env: {}, home: "/home/u", hostname: "b", exists: () => false });
  const win = makePlatform({ platform: "win32", env: {}, home: "C:/u", hostname: "b", exists: () => false });
  assert.equal(cleanFolder(os.tmpdir(), true, linux), os.tmpdir());
  assert.throws(() => cleanFolder("/tmp", true, win), /drive letter/);
});

test("project state saves whole with no tmp file left behind", async () => {
  const r = await rig();
  r.api.view();
  assert.deepEqual(fs.readdirSync(r.dir).filter((f) => f.endsWith(".tmp")), []);
  assert.equal(JSON.parse(fs.readFileSync(path.join(r.dir, "projects.json"), "utf8")).version, 1);
  r.close();
});

test("folders map to every machine by home folder and PATCH validates them", async () => {
  const home = os.homedir().split(path.sep).join("/");
  const two = [{ name: "MAIN-PC", label: "main", local: true }, { name: "STREAM-PC", label: "stream", local: false, ssh: "josh@stream-pc", home: "D:/Users/Stage" }];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "projects-test-"));
  const folder = path.join(dir, "Library Nook");
  fs.mkdirSync(folder);
  const r = await rig({ setup: { get: () => ({ machines: two }) } });
  try {
    const own = (await (await r.call("/api/projects")).json()).projects.find((p) => p.id === "MAIN-PC");
    assert.equal(own.folders["MAIN-PC"], own.folder);
    assert.equal(own.folders["STREAM-PC"], `D:/Users/Stage${own.folder.split(path.sep).join("/").slice(home.length)}`);

    assert.equal((await put(r, { id: "MAIN-PC", folders: { "STREAM-PC": "D:/Work/Nook" } })).status, 200);
    const set = (await (await r.call("/api/projects")).json()).projects.find((p) => p.id === "MAIN-PC");
    assert.equal(set.folders["STREAM-PC"], "D:/Work/Nook");

    for (const bad of [{ "NOPE-PC": "D:/x" }, { "MAIN-PC": path.join(dir, "missing") }, { "STREAM-PC": "relative/path" }, { "STREAM-PC": 'D:/x"; del' }, ["D:/x"], "D:/x"]) {
      assert.equal((await put(r, { id: "MAIN-PC", folders: bad })).status, 400, JSON.stringify(bad));
    }
    assert.equal((await put(r, { id: "MAIN-PC", folders: { "MAIN-PC": folder } })).status, 200);
  } finally {
    r.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function monoRig(extra = "") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "projects-rail-"));
  const store = path.join(dir, "leveldb");
  fs.mkdirSync(store);
  const remoteFile = path.join(dir, "remote.json");
  fs.writeFileSync(remoteFile, JSON.stringify([{ name: "STREAM-PC", environmentId: "env1", token: "SECRET", ssh: { target: "josh@stream-pc" } }]));
  const recent = ["C:/Users/joshb/Documents/Library Nook", "remote://env1/C:/Users/Josh/Documents/Library Nook", "C:/Users/joshb/Documents/Personal/canopy", "C:/Users/joshb/Documents/Personal/two-pc", "C:/Users/joshb/agent-rules", "C:/Users/joshb/old-thing"].map((p, i) => ({ path: p, openedAt: i }));
  const order = ["C:/Users/joshb/Documents/Personal/canopy", "C:/Users/joshb/Documents/Library Nook", "remote://env1/C:/Users/Josh/Documents/Library Nook", "C:/Users/joshb/Documents/Personal/two-pc"];
  const archived = [{ path: "c:/users/joshb/OLD-thing/", archivedAt: 1 }];
  const log = path.join(store, "000007.log");
  fs.writeFileSync(log, Buffer.concat([Buffer.from("\x00monocode.recentProjects\x01" + JSON.stringify(recent) + "\x00monocode.projectRailOrder\x01" + JSON.stringify(order) + "\x00monocode.archivedProjects\x01" + JSON.stringify(archived) + extra)]));
  const importer = ({ machines: m }) => importMonocode({ machines: m, remoteFile, storageDir: store });
  const file = path.join(dir, "projects.json");
  const make = () => createProjects({ file, setup: { get: () => ({ machines }) }, importer });
  return { dir, store, log, importer, file, make };
}

test("rail import: every MonoCode project, in its order, archived ones skipped, remote on its own host", () => {
  const r = monoRig();
  const v = r.make().view();
  assert.deepEqual(v.projects.map((p) => [p.name, p.host]), [
    ["canopy", "MAIN-PC"], ["Library Nook", "MAIN-PC"], ["Library Nook on STREAM-PC", "STREAM-PC"], ["two-pc", "MAIN-PC"], ["agent-rules", "MAIN-PC"]]);
  const nook = v.projects.find((p) => p.name === "Library Nook on STREAM-PC");
  assert.deepEqual(Object.keys(nook.folders), ["STREAM-PC"]);
  assert.equal(v.projects.some((p) => p.name === "old-thing"), false);
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test("rail import is idempotent, keeps edits, and renames a machine entry only once", () => {
  const r = monoRig();
  const old = (id, name, folder, archived) => ({ id, host: id, name, folder, color: "blue", logo: null, logoRev: 0, pinned: false, archived, deleted: false });
  fs.writeFileSync(r.file, JSON.stringify({ version: 1, imported: "monocode", projects: [old("MAIN-PC", "Main-PC", String.raw`C:\Users\joshb\Documents\Library Nook`, false), old("STREAM-PC", "Stream-PC", String.raw`C:\Users\josh\Documents`, true)] }));
  const first = r.make().view();
  const nook = first.projects.find((p) => p.id === "MAIN-PC");
  assert.equal(nook.name, "Library Nook");
  assert.equal(nook.color, "blue");
  assert.equal(first.projects.find((p) => p.id === "STREAM-PC").name, "Stream-PC");
  fs.writeFileSync(r.file, fs.readFileSync(r.file, "utf8").replace('"name": "Library Nook"', '"name": "Josh Nook"'));
  const again = r.make().view();
  assert.equal(again.projects.length, 6);
  assert.deepEqual(again.projects.map((p) => p.id).slice(0, 2), [first.projects[0].id, "MAIN-PC"]);
  assert.equal(again.projects.find((p) => p.id === "MAIN-PC").name, "Josh Nook");
  assert.equal(new Set(again.projects.map((p) => p.id)).size, 6);
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test("rail import re-reads only when the storage files change", () => {
  const r = monoRig();
  const machs = [{ name: "MAIN-PC", local: true }, { name: "STREAM-PC", local: false, ssh: "josh@stream-pc" }];
  assert.equal(r.importer({ machines: machs }).cached, false);
  assert.equal(r.importer({ machines: machs }).cached, true);
  const later = new Date(Date.now() + 5000);
  fs.utimesSync(r.log, later, later);
  assert.equal(r.importer({ machines: machs }).cached, false);
  fs.rmSync(r.dir, { recursive: true, force: true });
});

test("B050: the editor is found in /Applications on macOS and in Program Files on Windows", async () => {
  const mac = makePlatform({ platform: "darwin", home: "/Users/j", env: {} });
  assert.deepEqual(editorExe({ plat: mac, env: {}, exists: (f) => f === "/Applications/Visual Studio Code.app" }), ["code", "open", ["-a", "/Applications/Visual Studio Code.app"]]);
  assert.deepEqual(editorExe({ plat: mac, env: {}, exists: (f) => f === "/Users/j/Applications/Cursor.app" }), ["cursor", "open", ["-a", "/Users/j/Applications/Cursor.app"]]);
  const win = makePlatform({ platform: "win32", home: "C:\\Users\\j", env: {} });
  const exe = "C:\\Program Files\\Microsoft VS Code\\Code.exe";
  assert.deepEqual(editorExe({ plat: win, env: { ProgramFiles: "C:\\Program Files" }, exists: (f) => f === exe }), ["code", exe, []]);
  assert.equal(editorExe({ plat: win, env: {}, exists: () => false }), null);
});

test("B051: a remote machine with a home folder gets its default folder under that home", async () => {
  const mac = [machines[0], { name: "MAC", label: "mac", local: false, ssh: "josh@mac", home: "/Users/josh" }];
  const r = await rig({ setup: { get: () => ({ machines: mac }) } });
  try {
    const v = await (await r.call("/api/projects")).json();
    assert.equal(v.projects.find((p) => p.host === "MAC").folder, "/Users/josh/Documents");
  } finally { r.close(); }
});

test("B133: a MonoCode project whose folder was changed is not imported again", async () => {
  const importer = () => ({ entries: [{ host: "MAIN-PC", folder: "C:/x/canopy" }], source: "monocode" });
  const r = await rig({ importer });
  try {
    const id = (await (await r.call("/api/projects")).json()).projects[0].id;
    assert.match(id, /^mc-/);
    assert.equal((await put(r, { id, folder: r.dir })).status, 200);
    const v = await (await r.call("/api/projects")).json();
    assert.deepEqual(v.projects.filter((p) => p.id === id).map((p) => p.folder), [r.dir]);
    assert.equal(new Set(v.projects.map((p) => p.id)).size, v.projects.length);
  } finally { r.close(); }
});

test("B210: deleted projects do not count toward the limit", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "projects-test-"));
  const one = (i, deleted) => ({ id: `p-${i}`, host: i === 0 ? "MAIN-PC" : "STREAM-PC", name: `n${i}`, folder: null, color: null, logo: null, logoRev: 0, pinned: false, archived: false, deleted });
  fs.writeFileSync(path.join(dir, "projects.json"), JSON.stringify({ version: 1, imported: null, projects: Array.from({ length: 100 }, (_, i) => one(i, i > 0 && i < 6)) }));
  const r = await rig({ file: path.join(dir, "projects.json") });
  try {
    const res = await post(r, { name: "One more", host: "STREAM-PC", folder: "C:/Users/josh/code" });
    assert.equal(res.status, 200);
  } finally { r.close(); }
  fs.rmSync(dir, { recursive: true, force: true });
});

test("B265: reveal gets the folder in the OS's own form", async () => {
  const r = await rig();
  try {
    assert.equal((await put(r, { id: "MAIN-PC", folder: r.dir.replace(/\\/g, "/") })).status, 200);
    assert.equal((await r.call("/api/projects/MAIN-PC/reveal", { method: "POST" })).status, 200);
    assert.deepEqual(r.launched, [["reveal", r.dir]]);
  } finally { r.close(); }
});

test("B266: a save that fails leaves the project unchanged", async () => {
  const r = await rig();
  try {
    await r.call("/api/projects");
    const real = fs.renameSync;
    fs.renameSync = () => { throw Object.assign(new Error("disk full"), { code: "ENOSPC" }); };
    let code;
    try { code = (await put(r, { id: "STREAM-PC", name: "Renamed" })).status; } finally { fs.renameSync = real; }
    assert.equal(code, 500);
    const v = await (await r.call("/api/projects")).json();
    assert.equal(v.projects.find((p) => p.id === "STREAM-PC").name, "Stream-PC");
  } finally { r.close(); }
});

test("branches route: local projects only, non-git folders answer 409, POST needs same-site", async () => {
  const r = await rig();
  await put(r, { id: "MAIN-PC", folder: r.dir });
  assert.equal((await r.call("/api/projects/MAIN-PC/branches")).status, 409);
  assert.equal((await r.call("/api/projects/STREAM-PC/branches")).status, 409);
  assert.equal((await r.call("/api/projects/NOPE/branches")).status, 404);
  const post = (headers) => r.call("/api/projects/MAIN-PC/branches", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ branch: "x" }) });
  assert.equal((await post({})).status, 409);
  assert.equal((await post({ origin: "http://evil.example" })).status, 403);
  r.close();
});

test("a malformed percent id is a 400, and a logo whose file is gone is a 404", async () => {
  const r = await rig();
  assert.equal((await r.call("/api/projects/%E0%A4%A")).status, 400);
  assert.equal((await r.call("/api/projects/MAIN-PC/logo", { method: "PUT", body: PNG })).status, 200);
  fs.rmSync(path.join(r.dir, "project-logos", "MAIN-PC.png"));
  assert.equal((await r.call("/api/projects/MAIN-PC/logo")).status, 404);
  r.close();
});

test("machineHome drops a trailing separator so a folder under it still matches", () => {
  assert.equal(machineHome({ home: "/Users/j/" }), "/Users/j");
  assert.equal(machineHome({ home: "C:\\Users\\j\\" }), "C:/Users/j");
  assert.equal(machineHome({ home: "/" }), "/");
  assert.equal(machineHome({ home: "C:/" }), "C:/");
  assert.equal(machineHome({ home: "C:\\" }), "C:/");
  assert.equal(mapHome("/Users/j/code", machineHome({ home: "/Users/j/" }), "/h"), "/h/code");
});

test("mapHome maps children of a root home from both root forms", () => {
  assert.equal(mapHome("C:/work", machineHome({ home: "C:/" }), "/h"), "/h/work");
  assert.equal(mapHome("/work", machineHome({ home: "/" }), "C:/Users/j"), "C:/Users/j/work");
  assert.equal(mapHome("/work", "/", "/"), "/work");
  assert.equal(mapHome("C:/work", "C:/", "D:/"), "D:/work");
  assert.equal(mapHome("/Users/j/code", "/Users/j", "/h"), "/h/code");
  assert.equal(mapHome("/Users/jx/code", "/Users/j", "/h"), null);
});

test("foreman-accounts answers only for a registered workspace root and lists folders with task.md", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "foreman-test-"));
  const root = path.join(tmp, "customers");
  for (const name of ["globex", "acme"]) { fs.mkdirSync(path.join(root, name), { recursive: true }); fs.writeFileSync(path.join(root, name, "task.md"), "x"); }
  fs.mkdirSync(path.join(root, "initech"));
  fs.mkdirSync(path.join(tmp, "other"));
  fs.mkdirSync(path.join(tmp, "home"));
  fs.writeFileSync(path.join(tmp, "home", "workspaces.json"), JSON.stringify({ schema: "foreman-plugin-workspaces/1", workspaces: [{ id: "c", root, team: true }] }));
  const prev = process.env.FOREMAN_HOME;
  process.env.FOREMAN_HOME = path.join(tmp, "home");
  const r = await rig();
  try {
    const ask = async (f, headers) => (await r.call(`/api/projects/foreman-accounts?folder=${encodeURIComponent(f)}`, { headers })).json();
    const hit = await ask(root);
    assert.equal(hit.workspace, true);
    assert.equal(hit.root, fs.realpathSync(root));
    assert.deepEqual(hit.accounts.map((a) => a.key), ["acme", "globex"]);
    assert.equal(hit.accounts[0].folder, path.join(fs.realpathSync(root), "acme"));
    assert.deepEqual(await ask(path.join(tmp, "other")), { workspace: false });
    assert.deepEqual(await ask(path.join(tmp, "missing")), { workspace: false });
    assert.equal((await r.call(`/api/projects/foreman-accounts?folder=${encodeURIComponent(root)}`, { headers: { origin: "http://evil.example" } })).status, 403);
  } finally {
    if (prev === undefined) delete process.env.FOREMAN_HOME; else process.env.FOREMAN_HOME = prev;
    r.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("POST makes a folderless topic project from a name alone, keeps it across reload, and checks keywords", async () => {
  const r = await rig();
  const v = await (await post(r, { name: "Zendesk Self-Service", host: "MAIN-PC" })).json();
  const made = v.projects.find((p) => p.name === "Zendesk Self-Service");
  assert.deepEqual([made.folder, made.color, made.topic], [null, null, { keywords: ["zendesk", "self", "service"] }]);
  const own = await (await post(r, { name: "Tickets", host: "MAIN-PC", topic: { keywords: [" Zendesk ", "zendesk", "ZD"] } })).json();
  assert.deepEqual(own.projects.find((p) => p.name === "Tickets").topic, { keywords: ["Zendesk", "ZD"] });
  const again = createProjects({ file: path.join(r.dir, "projects.json"), setup: { get: () => ({ machines }) } }).view();
  assert.deepEqual(again.projects.find((p) => p.name === "Tickets").topic.keywords, ["Zendesk", "ZD"]);
  for (const topic of [{ keywords: "zendesk" }, { keywords: [3] }, { keywords: ["x".repeat(41)] }, []]) assert.equal((await post(r, { name: "Bad", host: "MAIN-PC", topic })).status, 400);
  const nofolder = await post(r, { name: "No", host: "MAIN-PC", folder: "relative" });
  assert.match((await nofolder.json()).error, /^folder /);
  r.close();
});

test("an old projects.json entry with no topic loads unchanged", async () => {
  const r = await rig();
  fs.writeFileSync(path.join(r.dir, "projects.json"), JSON.stringify({ version: 1, projects: [{ id: "p-old", host: "MAIN-PC", name: "Old", folder: null, color: null, logo: null, logoRev: 0, pinned: false, archived: false, deleted: false }] }));
  const v = createProjects({ file: path.join(r.dir, "projects.json"), setup: { get: () => ({ machines }) } }).view();
  assert.equal(v.projects.find((p) => p.id === "p-old").topic, undefined);
  r.close();
});
