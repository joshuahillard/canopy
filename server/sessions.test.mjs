import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "./server.mjs";

const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-claude.mjs");

const listen = (s) => new Promise((r) => s.listen(0, "127.0.0.1", () => r(s.address().port)));
const close = async (s) => { s.closeClients(); s.closeAllConnections(); await new Promise((r) => s.close(r)); await s.sessions.shutdown(); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aw-sess-"));
  const dataDir = path.join(root, "data");
  const sessionsDir = path.join(root, "sessions");
  const cwd = path.join(root, "work");
  fs.mkdirSync(cwd);
  const argvFile = path.join(root, "argv.json");
  const start = async (dir = sessionsDir) => {
    const server = createServer({ dataDir, sessionsDir: dir, claudeCommand: [process.execPath, FAKE], claudeEnv: { FAKE_CLAUDE_ARGV_FILE: argvFile } });
    const port = await listen(server);
    return { server, port };
  };
  const api = (port) => async (method, p, body) => {
    const r = await fetch(`http://127.0.0.1:${port}${p}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    return { status: r.status, body: text ? JSON.parse(text) : null };
  };
  return { root, cwd, sessionsDir, argvFile, start, api, ...(await start()) };
}

function openWs(port, id) {
  const events = [];
  const listeners = new Set();
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/sessions/${id}`);
  ws.addEventListener("message", (m) => {
    const msg = JSON.parse(m.data);
    const batch = msg.type === "replay" ? msg.events : [msg.event];
    for (const e of batch) events.push(e);
    listeners.forEach((f) => f());
  });
  const opened = new Promise((res, rej) => { ws.addEventListener("open", res); ws.addEventListener("error", rej); });
  const waitFor = (pred, ms = 5000) =>
    new Promise((resolve, reject) => {
      const check = () => {
        const hit = events.find(pred);
        if (hit) { listeners.delete(check); clearTimeout(timer); resolve(hit); }
      };
      const timer = setTimeout(() => {
        listeners.delete(check);
        reject(new Error(`timeout waiting for event; saw ${events.map((e) => e.type).join(",")}`));
      }, ms);
      listeners.add(check);
      check();
    });
  return { ws, events, opened, waitFor };
}

async function waitStatus(call, id, status, ms = 5000) {
  const end = Date.now() + ms;
  let s;
  while (Date.now() < end) {
    s = (await call("GET", `/api/sessions/${id}`)).body.session;
    if (s.status === status) return s;
    await sleep(25);
  }
  throw new Error(`status stayed ${s?.status}, wanted ${status}`);
}

const cleanup = async (t, ...servers) => {
  for (const s of servers) await close(s);
  fs.rmSync(t.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
};

test("full flow over HTTP and WebSocket with permission", async () => {
  const t = await setup();
  const call = t.api(t.port);
  try {
    const created = await call("POST", "/api/sessions", { cwd: t.cwd, prompt: "run a tool", model: "m1" });
    assert.equal(created.status, 201);
    const id = created.body.id;
    const w = openWs(t.port, id);
    await w.opened;
    await w.waitFor((e) => e.type === "text_delta");
    await w.waitFor((e) => e.type === "tool_use");
    const perm = await w.waitFor((e) => e.type === "permission_request");
    assert.equal(perm.requestId, "perm-1");
    assert.equal((await waitStatus(call, id, "waiting")).pending[0].requestId, "perm-1");

    const ok = await call("POST", `/api/sessions/${id}/permission`, { requestId: "perm-1", allow: true });
    assert.equal(ok.status, 200);
    const tr = await w.waitFor((e) => e.type === "tool_result");
    assert.equal(tr.content, "hi");
    const result = await w.waitFor((e) => e.type === "result");
    assert.equal(result.costUsd, 0.0123);
    await waitStatus(call, id, "idle");

    const joined = JSON.parse(fs.readFileSync(t.argvFile, "utf8")).join(" ");
    assert.ok(joined.includes("--permission-prompt-tool stdio"));
    assert.ok(joined.includes("--include-partial-messages"));
    assert.ok(joined.includes("--permission-mode default"));
    assert.ok(joined.includes("--model m1"));
    w.ws.close();
  } finally {
    await cleanup(t, t.server);
  }
});

test("follow-up send and queue", async () => {
  const t = await setup();
  const call = t.api(t.port);
  try {
    const id = (await call("POST", "/api/sessions", { cwd: t.cwd, prompt: "hello" })).body.id;
    await waitStatus(call, id, "idle");
    const w = openWs(t.port, id);
    await w.opened;
    const a = await call("POST", `/api/sessions/${id}/send`, { text: "slow one" });
    const b = await call("POST", `/api/sessions/${id}/send`, { text: "second" });
    assert.equal(a.status, 202);
    assert.equal(a.body.queued, false);
    assert.equal(b.status, 202);
    assert.equal(b.body.queued, true);
    await w.waitFor((e) => e.type === "assistant_text" && e.text === "Echo: second");
    await waitStatus(call, id, "idle");
    const texts = w.events.filter((e) => e.type === "assistant_text").map((e) => e.text);
    assert.deepEqual(texts.slice(-2), ["Echo: slow one", "Echo: second"]);
    w.ws.close();
  } finally {
    await cleanup(t, t.server);
  }
});

test("deny path returns an error tool_result", async () => {
  const t = await setup();
  const call = t.api(t.port);
  try {
    const id = (await call("POST", "/api/sessions", { cwd: t.cwd, prompt: "use a tool" })).body.id;
    const w = openWs(t.port, id);
    await w.opened;
    const perm = await w.waitFor((e) => e.type === "permission_request");
    const r = await call("POST", `/api/sessions/${id}/permission`, { requestId: perm.requestId, allow: false, message: "no" });
    assert.equal(r.status, 200);
    const tr = await w.waitFor((e) => e.type === "tool_result");
    assert.equal(tr.isError, true);
    await w.waitFor((e) => e.type === "result");
    w.ws.close();
  } finally {
    await cleanup(t, t.server);
  }
});

test("stop ends the session and send resumes it", async () => {
  const t = await setup();
  const call = t.api(t.port);
  try {
    const id = (await call("POST", "/api/sessions", { cwd: t.cwd, prompt: "hello" })).body.id;
    const claudeId = (await waitStatus(call, id, "idle")).claudeSessionId;
    assert.ok(claudeId);
    const w = openWs(t.port, id);
    await w.opened;
    const stopped = await call("POST", `/api/sessions/${id}/stop`);
    assert.equal(stopped.status, 200);
    assert.equal(stopped.body.status, "stopped");
    await w.waitFor((e) => e.type === "end");
    assert.equal((await call("GET", `/api/sessions/${id}`)).body.session.status, "stopped");

    const s = await call("POST", `/api/sessions/${id}/send`, { text: "again" });
    assert.equal(s.status, 202);
    await w.waitFor((e) => e.type === "assistant_text" && e.text === "Echo: again");
    const argv = JSON.parse(fs.readFileSync(t.argvFile, "utf8"));
    assert.equal(argv[argv.indexOf("--resume") + 1], claudeId);
    w.ws.close();
  } finally {
    await cleanup(t, t.server);
  }
});

test("persistence survives a server restart", async () => {
  const t = await setup();
  let second;
  try {
    const call = t.api(t.port);
    const id = (await call("POST", "/api/sessions", { cwd: t.cwd, prompt: "persist me" })).body.id;
    await waitStatus(call, id, "idle");
    assert.ok(fs.existsSync(path.join(t.sessionsDir, `${id}.json`)));
    assert.ok(fs.existsSync(path.join(t.sessionsDir, `${id}.jsonl`)));
    const crashed = path.join(t.root, "crashed");
    fs.cpSync(t.sessionsDir, crashed, { recursive: true });
    await close(t.server);

    second = await t.start(crashed);
    const call2 = t.api(second.port);
    const list = (await call2("GET", "/api/sessions")).body.sessions;
    assert.equal(list.length, 1);
    assert.equal(list[0].id, id);
    assert.equal(list[0].status, "stopped");
    assert.equal(list[0].note, "process lost on server restart; reconnect not supported");

    const got = (await call2("GET", `/api/sessions/${id}`)).body;
    assert.ok(got.transcript.some((e) => e.type === "assistant_text" && e.text === "Echo: persist me"));

    const w = openWs(second.port, id);
    await w.opened;
    await w.waitFor((e) => e.type === "result");
    assert.ok(w.events.some((e) => e.type === "user" && e.text === "persist me"));
    w.ws.close();
  } finally {
    await cleanup(t, ...(second ? [second.server] : []));
  }
});

test("rename, archive, delete and bad input", async () => {
  const t = await setup();
  const call = t.api(t.port);
  try {
    const id = (await call("POST", "/api/sessions", { cwd: t.cwd, prompt: "hello" })).body.id;
    await waitStatus(call, id, "idle");

    const p = await call("PATCH", `/api/sessions/${id}`, { title: "New title" });
    assert.equal(p.status, 200);
    assert.equal(p.body.title, "New title");
    assert.equal((await call("PATCH", `/api/sessions/${id}`, { title: "" })).status, 400);

    const a = await call("POST", `/api/sessions/${id}/archive`);
    assert.equal(a.status, 200);
    assert.equal(a.body.archived, true);
    assert.equal(a.body.status, "stopped");

    assert.equal((await call("POST", "/api/sessions", { cwd: path.join(t.cwd, "missing"), prompt: "x" })).status, 400);
    assert.equal((await call("POST", "/api/sessions", { cwd: t.cwd, prompt: "   " })).status, 400);

    assert.equal((await call("GET", "/api/sessions/nope")).status, 404);
    assert.equal((await call("POST", "/api/sessions/nope/send", { text: "x" })).status, 404);

    const id2 = (await call("POST", "/api/sessions", { cwd: t.cwd, prompt: "hello" })).body.id;
    await waitStatus(call, id2, "idle");
    const bad = await call("POST", `/api/sessions/${id2}/permission`, { requestId: "nope", allow: true });
    assert.equal(bad.status, 404);

    const del = await call("DELETE", `/api/sessions/${id}`);
    assert.equal(del.status, 204);
    assert.equal((await call("GET", `/api/sessions/${id}`)).status, 404);
    assert.ok(!fs.existsSync(path.join(t.sessionsDir, `${id}.json`)));
    assert.ok(!fs.existsSync(path.join(t.sessionsDir, `${id}.jsonl`)));
  } finally {
    await cleanup(t, t.server);
  }
});

test("cross-site origin is refused for session routes and the socket", async () => {
  const t = await setup();
  const call = t.api(t.port);
  try {
    const evil = await fetch(`http://127.0.0.1:${t.port}/api/sessions`, {
      method: "POST", headers: { "content-type": "text/plain", origin: "https://evil.example" },
      body: JSON.stringify({ cwd: t.cwd, prompt: "x" }),
    });
    assert.equal(evil.status, 403);
    assert.equal((await call("GET", "/api/sessions")).body.sessions.length, 0);

    const same = await fetch(`http://127.0.0.1:${t.port}/api/sessions`, { headers: { origin: `http://127.0.0.1:${t.port}` } });
    assert.equal(same.status, 200);

    const id = (await call("POST", "/api/sessions", { cwd: t.cwd, prompt: "hello" })).body.id;
    await waitStatus(call, id, "idle");
    const ws = new WebSocket(`ws://127.0.0.1:${t.port}/ws/sessions/${id}`, { headers: { origin: "https://evil.example" } });
    const opened = await new Promise((r) => { ws.addEventListener("open", () => r(true)); ws.addEventListener("error", () => r(false)); });
    assert.equal(opened, false);
  } finally {
    await cleanup(t, t.server);
  }
});
