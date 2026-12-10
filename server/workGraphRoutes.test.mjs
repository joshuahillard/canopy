import { after, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { json } from "./http.mjs";
import { createWorkGraph } from "./workGraphRoutes.mjs";
import { noteFile } from "./workGraphActions.mjs";

const roots = [];
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "wg-route-")); roots.push(d); return d; };
after(() => { for (const d of roots) fs.rmSync(d, { recursive: true, force: true }); });

const NOW = new Date(2026, 5, 15, 12, 0, 0).getTime();

async function call(wg, method, target, body) {
  const res = { head: null, body: "", writeHead(c, h) { this.head = { c, h }; }, end(b) { this.body = b; } };
  const readBody = (req, r, cb) => cb(body ?? {});
  const handled = await wg.handle({ method }, res, new URL(target, "http://x"), { json, readBody });
  return { handled, code: res.head?.c, body: res.body ? JSON.parse(res.body) : null };
}

function vaultWithData() {
  const vault = mk();
  fs.writeFileSync(path.join(vault, "A.md"), "---\nnode_kind: output\ntitle: A\n---\n[[B]]\n");
  fs.writeFileSync(path.join(vault, "B.md"), "---\nnode_kind: project\ntitle: B\n---\n");
  const dir = path.join(vault, "Operations/Work Memory/receipts/2026-06-15");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "r.json"), JSON.stringify({ recorded_at: new Date(2026, 5, 15, 9).toISOString(), capture_source: "stop-hook", session_id: "s", evidence: { files_touched: [path.join(vault, "A.md")], commit_refs_observed: ["abcdef1"] } }));
  return vault;
}

test("graph route returns the payload shape", async () => {
  const vault = vaultWithData();
  const wg = createWorkGraph({ vaultPath: () => vault, now: () => NOW });
  const r = await call(wg, "GET", "/api/workgraph/graph");
  assert.equal(r.handled, true);
  assert.equal(r.code, 200);
  assert.deepEqual(r.body.kinds, ["output", "project"]);
  assert.equal(r.body.nodes.length, 2);
  assert.equal(r.body.links.length, 1);
  assert.equal(r.body.heat.length, 365);
  assert.equal(r.body.days, 90);
  assert.equal(r.body.flow.asks, 1);
  assert.ok(typeof r.body.generated === "string");
});

test("non-GET is 405 and other paths are left alone", async () => {
  const wg = createWorkGraph({ vaultPath: () => vaultWithData(), now: () => NOW });
  assert.equal((await call(wg, "POST", "/api/workgraph/graph")).code, 405);
  assert.equal((await call(wg, "GET", "/api/workgraph/nope")).handled, false);
});

test("no vault or a missing folder answers needsVault", async () => {
  for (const p of [null, path.join(os.tmpdir(), "wg-route-missing-folder")]) {
    const r = await call(createWorkGraph({ vaultPath: () => p }), "GET", "/api/workgraph/graph");
    assert.equal(r.code, 200);
    assert.deepEqual(r.body, { needsVault: true });
  }
});

test("days route defaults to 365, honors N and caps at 730", async () => {
  const wg = createWorkGraph({ vaultPath: () => vaultWithData(), now: () => NOW });
  assert.equal((await call(wg, "GET", "/api/workgraph/days")).body.days.length, 365);
  const r = await call(wg, "GET", "/api/workgraph/days?days=7");
  assert.equal(r.body.days.length, 7);
  assert.deepEqual(r.body.days.at(-1), { date: "2026-06-15", total: 1, commits: 1, sessions: 1, byRepo: {}, bySource: { "stop-hook": 1 } });
  assert.equal((await call(wg, "GET", "/api/workgraph/days?days=9999")).body.days.length, 730);
});

test("the env override wins and a read error is a short 500 without paths", async () => {
  const vault = vaultWithData();
  process.env.CANOPY_WORKGRAPH_VAULT = vault;
  try {
    const r = await call(createWorkGraph({ vaultPath: () => null, now: () => NOW }), "GET", "/api/workgraph/graph");
    assert.equal(r.body.nodes.length, 2);
    const bad = await call(createWorkGraph({ vaultPath: () => null, now: () => { throw new Error(`boom ${vault}`); } }), "GET", "/api/workgraph/graph");
    assert.equal(bad.code, 500);
    assert.ok(!bad.body.error.includes(path.dirname(vault)));
    assert.ok(bad.body.error.includes(path.basename(vault)));
  } finally { delete process.env.CANOPY_WORKGRAPH_VAULT; }
});

const dayName = (n) => { const d = new Date(2026, 5, 15 + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const hashTree = (dir) => {
  const h = crypto.createHash("sha256");
  const rec = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) { const f = path.join(d, e.name); if (e.isDirectory()) rec(f); else h.update(f).update(fs.readFileSync(f)); } };
  rec(dir);
  return h.digest("hex");
};

function snoozeRig() {
  const vault = vaultWithData();
  const snoozeFile = path.join(mk(), "workgraph-snooze.json");
  let t = NOW;
  const wg = createWorkGraph({ vaultPath: () => vault, now: () => t, snoozeFile });
  return { vault, snoozeFile, wg, setNow: (v) => { t = v; } };
}

test("snooze: GET starts empty, POST sets and clears, the vault is never written", async () => {
  const { vault, snoozeFile, wg } = snoozeRig();
  const before = hashTree(vault);
  assert.deepEqual((await call(wg, "GET", "/api/workgraph/snooze")).body, { snoozed: {} });
  const set = await call(wg, "POST", "/api/workgraph/snooze", { path: "A.md", until: dayName(5) });
  assert.equal(set.code, 200);
  assert.deepEqual(set.body, { snoozed: { "A.md": dayName(5) } });
  assert.deepEqual(JSON.parse(fs.readFileSync(snoozeFile, "utf8")), { "A.md": dayName(5) });
  assert.deepEqual((await call(wg, "GET", "/api/workgraph/graph")).body.snoozed, { "A.md": dayName(5) });
  assert.deepEqual((await call(wg, "POST", "/api/workgraph/snooze", { path: "A.md", until: null })).body, { snoozed: {} });
  assert.deepEqual(JSON.parse(fs.readFileSync(snoozeFile, "utf8")), {});
  assert.equal(hashTree(vault), before);
});

test("snooze: unknown path, bad date, past date and more than 90 days out are 400; exactly 90 is fine", async () => {
  const { wg } = snoozeRig();
  const bad = async (b) => (await call(wg, "POST", "/api/workgraph/snooze", b)).code;
  assert.equal(await bad({ path: "Nope.md", until: dayName(1) }), 400);
  assert.equal(await bad({ path: "../A.md", until: dayName(1) }), 400);
  assert.equal(await bad({ path: "A.md", until: "tomorrow" }), 400);
  assert.equal(await bad({ path: "A.md" }), 400);
  assert.equal(await bad({ path: "A.md", until: dayName(-1) }), 400);
  assert.equal(await bad({ path: "A.md", until: dayName(91) }), 400);
  assert.equal(await bad({ path: "A.md", until: dayName(90) }), 200);
  assert.equal((await call(wg, "PUT", "/api/workgraph/snooze")).code, 405);
});

test("snooze: expired entries are pruned on read and the file is rewritten", async () => {
  const { snoozeFile, wg, setNow } = snoozeRig();
  await call(wg, "POST", "/api/workgraph/snooze", { path: "A.md", until: dayName(2) });
  await call(wg, "POST", "/api/workgraph/snooze", { path: "B.md", until: dayName(10) });
  setNow(new Date(2026, 5, 17, 12).getTime());
  assert.deepEqual((await call(wg, "GET", "/api/workgraph/snooze")).body.snoozed, { "A.md": dayName(2), "B.md": dayName(10) });
  setNow(new Date(2026, 5, 18, 12).getTime());
  assert.deepEqual((await call(wg, "GET", "/api/workgraph/snooze")).body.snoozed, { "B.md": dayName(10) });
  assert.deepEqual(JSON.parse(fs.readFileSync(snoozeFile, "utf8")), { "B.md": dayName(10) });
});

test("attention: unsnoozed items only, reusing the cached build inside 30 seconds", async () => {
  const { vault, wg, setNow } = snoozeRig();
  const ask = (n) => fs.writeFileSync(path.join(vault, `${n}.md`), `---\nnode_kind: output\ntitle: ${n}\ntype: task\n---\nSECRET BODY\n`);
  ask("Ask1");
  ask("Ask2");
  const get = async () => (await call(wg, "GET", "/api/workgraph/attention")).body;
  assert.deepEqual(await get(), { count: 2, items: [
    { path: "Ask1.md", title: "Ask1", kind: "output", reason: "open ask, no ticket" },
    { path: "Ask2.md", title: "Ask2", kind: "output", reason: "open ask, no ticket" },
  ] });
  await call(wg, "POST", "/api/workgraph/snooze", { path: "Ask1.md", until: dayName(3) });
  assert.deepEqual((await get()).items.map((x) => x.path), ["Ask2.md"]);
  ask("Ask3");
  const t = new Date(Date.now() + 120_000);
  fs.utimesSync(path.join(vault, "Ask3.md"), t, t);
  assert.equal((await get()).count, 1, "inside the window the last build is reused");
  setNow(NOW + 31_000);
  assert.equal((await get()).count, 2);
  assert.ok(!JSON.stringify(await get()).includes("SECRET"));
});

test("noteFile rejects ..  and paths outside the scan, and a symlink", () => {
  const vault = vaultWithData();
  const outside = mk();
  fs.writeFileSync(path.join(outside, "X.md"), "---\nnode_kind: output\n---\n");
  // Windows without Developer Mode refuses file symlinks; the other checks still run there.
  let linked = true;
  try { fs.symlinkSync(path.join(outside, "X.md"), path.join(vault, "Link.md")); } catch { linked = false; }
  assert.equal(noteFile(vault, "A.md"), path.join(vault, "A.md"));
  for (const bad of ["../x.md", "a/../A.md", "Nope.md", "", null, "/etc/passwd"]) assert.throws(() => noteFile(vault, bad), { status: 400 }, String(bad));
  if (linked) assert.throws(() => noteFile(vault, "Link.md"), { status: 400 });
});
