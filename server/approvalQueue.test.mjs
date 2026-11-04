import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { spawn } from "node:child_process";
import { createApprovalQueue } from "./approvalQueue.mjs";

const CLI = path.join(import.meta.dirname, "..", "tools", "approval.mjs");

async function start() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "approval-queue-test-"));
  const file = path.join(dir, "q.json");
  const changes = [];
  const q = createApprovalQueue({ file, onChange: (p) => changes.push(p.length) });
  const server = http.createServer(async (req, res) => {
    if (!(await q.route(req, res, new URL(req.url, "http://x")))) { res.writeHead(404); res.end(); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, p, body) => {
    const r = await fetch(url + p, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const t = await r.text();
    return { status: r.status, body: t ? JSON.parse(t) : null };
  };
  return { call, url, dir, file, q, changes, close: () => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
const draft = { source: "codex", kind: "slack", title: "Reply to Sam", body: "Hi Sam" };

test("post, list, decide: approve", async () => {
  const t = await start();
  try {
    const { status, body } = await t.call("POST", "/api/approval-queue", draft);
    assert.equal(status, 200);
    assert.deepEqual((await t.call("GET", "/api/approval-queue")).body.items.map((i) => i.title), ["Reply to Sam"]);
    assert.equal((await t.call("GET", `/api/approval-queue/${body.id}`)).body.status, "pending");
    const d = await t.call("POST", `/api/approval-queue/${body.id}`, { decision: "approve" });
    assert.deepEqual(d.body, { id: body.id, status: "approved", decision: "approve", body: "Hi Sam" });
    assert.equal((await t.call("GET", "/api/approval-queue")).body.items.length, 0);
    assert.equal((await t.call("POST", `/api/approval-queue/${body.id}`, { decision: "drop" })).status, 409);
    assert.deepEqual(t.changes, [1, 0]);
  } finally { t.close(); }
});

test("edit returns the new body, drop returns none", async () => {
  const t = await start();
  try {
    const a = (await t.call("POST", "/api/approval-queue", draft)).body.id;
    const b = (await t.call("POST", "/api/approval-queue", draft)).body.id;
    assert.equal((await t.call("POST", `/api/approval-queue/${a}`, { decision: "edit" })).status, 400);
    assert.equal((await t.call("POST", `/api/approval-queue/${a}`, { decision: "edit", body: "Hello Sam" })).body.body, "Hello Sam");
    const d = (await t.call("POST", `/api/approval-queue/${b}`, { decision: "drop" })).body;
    assert.equal(d.decision, "drop");
    assert.equal(d.body, null);
  } finally { t.close(); }
});

test("validation and persistence", async () => {
  const t = await start();
  try {
    assert.equal((await t.call("POST", "/api/approval-queue", { body: "x" })).status, 400);
    assert.equal((await t.call("POST", "/api/approval-queue", { title: "t", body: "x".repeat(70_000) })).status, 413);
    assert.equal((await t.call("GET", "/api/approval-queue/nope")).status, 400);
    assert.equal((await t.call("GET", "/api/approval-queue/00000000-0000-0000-0000-000000000000")).status, 404);
    const id = (await t.call("POST", "/api/approval-queue", draft)).body.id;
    await t.q.flush();
    const again = createApprovalQueue({ file: t.file });
    assert.equal(again.pending()[0].id, id);
    assert.deepEqual(fs.readdirSync(t.dir), ["q.json"]);
  } finally { t.close(); }
});

const runCli = (t, args) => new Promise((resolve) => {
  const bodyFile = path.join(t.dir, "body.txt");
  fs.writeFileSync(bodyFile, "draft text");
  const p = spawn(process.execPath, [CLI, "post", "--kind", "slack", "--title", "T", "--body-file", bodyFile, ...args], {
    env: { ...process.env, CANOPY_URL: t.url, CANOPY_TOKEN: "x", CANOPY_APPROVAL_POLL_MS: "50" },
  });
  let out = "";
  p.stdout.on("data", (c) => (out += c));
  p.on("close", (code) => resolve({ code, out }));
});
const decideSoon = async (t, payload) => {
  for (let i = 0; i < 100; i++) {
    const [item] = t.q.pending();
    if (item) return t.call("POST", `/api/approval-queue/${item.id}`, payload);
    await new Promise((r) => setTimeout(r, 30));
  }
};

test("CLI --wait exits 0 on approve, 0 on edit with new body, 2 on drop, 3 on timeout", async () => {
  const t = await start();
  try {
    let run = runCli(t, ["--wait", "10"]);
    await decideSoon(t, { decision: "approve" });
    let r = await run;
    assert.equal(r.code, 0);
    assert.equal(JSON.parse(r.out).body, "draft text");

    run = runCli(t, ["--wait", "10"]);
    await decideSoon(t, { decision: "edit", body: "better" });
    r = await run;
    assert.equal(r.code, 0);
    assert.equal(JSON.parse(r.out).body, "better");

    run = runCli(t, ["--wait", "10"]);
    await decideSoon(t, { decision: "drop" });
    r = await run;
    assert.equal(r.code, 2);
    assert.equal(JSON.parse(r.out).decision, "drop");

    r = await runCli(t, ["--wait", "0.3"]);
    assert.equal(r.code, 3);
  } finally { t.close(); }
});
