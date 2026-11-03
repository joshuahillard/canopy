import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createServer } from "./server.mjs";
import { guardTranscript } from "./chatDelete.mjs";
import { localName } from "./setup.mjs";

const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), "cd-"));
const listen = (s) => new Promise((r) => s.listen(0, "127.0.0.1", () => r(s.address().port)));
const close = (s) => { s.closeClients(); s.closeAllConnections(); return new Promise((r) => s.close(r)); };

test("path guard", () => {
  const d = scratch();
  try {
    const root = path.join(d, "projects");
    const evil = path.join(d, "projects-evil");
    fs.mkdirSync(path.join(root, "p"), { recursive: true });
    fs.mkdirSync(evil);
    const ok = path.join(root, "p", "a.jsonl");
    fs.writeFileSync(ok, "{}\n");
    fs.writeFileSync(path.join(evil, "b.jsonl"), "{}\n");
    fs.writeFileSync(path.join(root, "p", "c.txt"), "x");
    assert.equal(guardTranscript(ok, [root]).real, fs.realpathSync(ok));
    assert.equal(guardTranscript(path.join(root, "p", "gone.jsonl"), [root]), null);
    assert.throws(() => guardTranscript(path.join(root, "p", "..", "..", "projects-evil", "b.jsonl"), [root]), { status: 400 });
    assert.throws(() => guardTranscript(path.join(evil, "b.jsonl"), [root]), { status: 400 });
    assert.throws(() => guardTranscript(path.join(root, "p", "c.txt"), [root]), { status: 400 });
    assert.throws(() => guardTranscript(root, [root]), { status: 400 });
    const link = path.join(root, "p", "link.jsonl");
    try {
      fs.symlinkSync(path.join(evil, "b.jsonl"), link);
      assert.throws(() => guardTranscript(link, [root]), { status: 400 });
    } catch (e) { if (e.code !== "EPERM") throw e; }
  } finally { fs.rmSync(d, { recursive: true, force: true }); }
});

test("POST /api/chats/delete removes transcript and subagent folder", async () => {
  const d = scratch();
  const prev = process.env.CLAUDE_PROJECTS;
  const proj = path.join(d, "projects");
  process.env.CLAUDE_PROJECTS = proj;
  const server = createServer({ dataDir: path.join(d, "data"), sessionsDir: path.join(d, "sessions") });
  const port = await listen(server);
  try {
    fs.mkdirSync(path.join(proj, "p", "s9", "subagents"), { recursive: true });
    const tp = path.join(proj, "p", "s9.jsonl");
    fs.writeFileSync(tp, "{}\n");
    fs.writeFileSync(path.join(proj, "p", "s9", "subagents", "a.jsonl"), "{}\n");
    const host = localName();
    const hook = await fetch(`http://127.0.0.1:${port}/hooks/UserPromptSubmit`, { method: "POST", headers: { "content-type": "application/json", "x-agent-host": host }, body: JSON.stringify({ session_id: "s9", cwd: "/x", prompt: "hi", transcript_path: tp }) });
    assert.equal(hook.status, 200);
    const del = (key) => fetch(`http://127.0.0.1:${port}/api/chats/delete`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key }) });
    assert.equal((await del("nope:zzz")).status, 404);
    const r = await del(`${host}:s9`);
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.ok, true);
    assert.equal(j.removed.length, 2);
    assert.equal(fs.existsSync(tp), false);
    assert.equal(fs.existsSync(path.join(proj, "p", "s9")), false);
    assert.equal((await del(`${host}:s9`)).status, 409);
  } finally {
    await close(server);
    if (prev === undefined) delete process.env.CLAUDE_PROJECTS; else process.env.CLAUDE_PROJECTS = prev;
    fs.rmSync(d, { recursive: true, force: true });
  }
});
