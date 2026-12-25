import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "./server.mjs";
import { spawn } from "node:child_process";
import { createSessionManager } from "./sessions.mjs";
import { SESSION_MODES } from "./claudeAdapter.mjs";
import { createAttachmentStore } from "./attachments.mjs";

const FAKE = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "fake-claude.mjs");

const listen = (s) => new Promise((r) => s.listen(0, "127.0.0.1", () => r(s.address().port)));
const close = async (s) => { s.closeClients(); s.closeAllConnections(); await new Promise((r) => s.close(r)); await s.sessions.shutdown(); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A child still dying can hold its folder on Windows; leftover temp files must not fail a test.
const rmBestEffort = (p) => { try { fs.rmSync(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch {} };

async function setup(env = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aw-sess-"));
  const dataDir = path.join(root, "data");
  const sessionsDir = path.join(root, "sessions");
  const cwd = path.join(root, "work");
  fs.mkdirSync(cwd);
  const argvFile = path.join(root, "argv.json");
  const start = async (dir = sessionsDir) => {
    const server = createServer({ dataDir, sessionsDir: dir, claudeCommand: [process.execPath, FAKE], claudeEnv: { FAKE_CLAUDE_ARGV_FILE: argvFile, ...env } });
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
  const waitFor = (pred, ms = 20000) =>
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

async function waitStatus(call, id, status, ms = 20000) {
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
  rmBestEffort(t.root);
};

test('saved session HTTP history includes events older than the 2000-event socket replay', async () => {
  const t = await setup();
  let restored;
  try {
    const id = 'long-saved-chat';
    fs.mkdirSync(t.sessionsDir, { recursive: true });
    fs.writeFileSync(path.join(t.sessionsDir, `${id}.json`), JSON.stringify({ id, status: 'stopped', cwd: t.cwd, model: 'claude-haiku-5-5' }));
    const transcript = Array.from({ length: 2105 }, (_, i) => ({ seq: i + 1, ts: new Date(i * 1000).toISOString(), type: 'user', text: `Message ${i + 1}` }));
    fs.writeFileSync(path.join(t.sessionsDir, `${id}.jsonl`), transcript.map(event => JSON.stringify(event)).join('\n') + '\n');
    restored = await t.start();
    const history = await t.api(restored.port)('GET', `/api/sessions/${id}`);
    assert.equal(history.status, 200);
    assert.equal(history.body.transcript.length, 2105);
    assert.equal(history.body.transcript[0].text, 'Message 1');
    assert.equal(history.body.transcript.at(-1).text, 'Message 2105');
    assert.equal(restored.server.sessions.get(id, 10).transcript.length, 10);
    const socket = openWs(restored.port, id);
    await socket.opened;
    await socket.waitFor(event => event.seq === 2105);
    assert.equal(socket.events.length, 2000);
    assert.equal(socket.events[0].seq, 106);
    socket.ws.close();
  } finally {
    await cleanup(t, ...[t.server, restored?.server].filter(Boolean));
  }
});

test("full flow over HTTP and WebSocket with permission", async () => {
  const t = await setup();
  const call = t.api(t.port);
  try {
    const created = await call("POST", "/api/sessions", { cwd: t.cwd, prompt: "run a tool question", model: "claude-opus-5-5" });
    assert.equal(created.status, 201);
    const id = created.body.id;
    const w = openWs(t.port, id);
    await w.opened;
    await w.waitFor((e) => e.type === "text_delta");
    await w.waitFor((e) => e.type === "tool_use");
    const perm = await w.waitFor((e) => e.type === "permission_request");
    assert.equal(perm.requestId, "perm-1");
    assert.equal((await waitStatus(call, id, "waiting")).pending[0].requestId, "perm-1");

    // An answer may replace the tool input, which is how AskUserQuestion gets the chosen options back.
    const ok = await call("POST", `/api/sessions/${id}/permission`, { requestId: "perm-1", allow: true, input: { answers: { "Which one?": "Blue" } } });
    assert.equal(ok.status, 200);
    const tr = await w.waitFor((e) => e.type === "tool_result");
    assert.equal(tr.content, JSON.stringify({ "Which one?": "Blue" }));
    const result = await w.waitFor((e) => e.type === "result");
    assert.equal(result.costUsd, 0.0123);
    assert.equal(result.total_cost_usd, 0.0123);
    assert.equal(result.model, "claude-opus-5-5");
    assert.deepEqual(result.usage, { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 3, cache_creation_input_tokens: 2 });
    await waitStatus(call, id, "idle");

    const joined = JSON.parse(fs.readFileSync(t.argvFile, "utf8")).join(" ");
    assert.ok(joined.includes("--permission-prompt-tool stdio"));
    assert.ok(joined.includes("--include-partial-messages"));
    assert.ok(joined.includes("--permission-mode default"));
    assert.ok(joined.includes("--model claude-opus-5-5"));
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

test("the socket replay frame says busy while a turn runs", async () => {
  const t = await setup();
  const call = t.api(t.port);
  try {
    const id = (await call("POST", "/api/sessions", { cwd: t.cwd, prompt: "hello" })).body.id;
    await waitStatus(call, id, "idle");
    await call("POST", `/api/sessions/${id}/send`, { text: "slow one" });
    await waitStatus(call, id, "running");
    const ws = new WebSocket(`ws://127.0.0.1:${t.port}/ws/sessions/${id}`);
    const replay = await new Promise((resolve, reject) => {
      ws.addEventListener("message", (m) => resolve(JSON.parse(m.data)), { once: true });
      ws.addEventListener("error", reject);
    });
    assert.equal(replay.type, "replay");
    assert.equal(replay.busy, true);
    assert.ok(replay.events.some((e) => e.type === "user" && e.text === "slow one"));
    ws.close();
    await waitStatus(call, id, "idle");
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

test("a model from the same engine resumes the same chat on the next turn", async () => {
  const t = await setup();
  try {
    const call = t.api(t.port);
    const id = (await call("POST", "/api/sessions", { cwd: t.cwd, model: "claude-haiku-5-5", prompt: "first" })).body.id;
    const w = openWs(t.port, id);
    await w.opened;
    const first = await w.waitFor((e) => e.type === "result");
    assert.equal(first.model, "claude-haiku-5-5");
    assert.equal((await call("PATCH", `/api/sessions/${id}`, { model: "claude-sonnet-5-5" })).status, 200);
    await call("POST", `/api/sessions/${id}/send`, { text: "second" });
    const next = await w.waitFor((e) => e.type === "result" && e.seq > first.seq);
    assert.equal(next.model, "claude-sonnet-5-5");
    assert.equal((await call("GET", "/api/sessions")).body.sessions.length, 1);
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
    assert.equal((await call("PATCH", `/api/sessions/${id}`, { model: "claude-haiku-5-5", mode: "plan" })).status, 200);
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
    assert.equal(list[0].note, "Resumes on your next message.");
    assert.equal(list[0].model, "claude-haiku-5-5");
    assert.equal(list[0].mode, "plan");

    const got = (await call2("GET", `/api/sessions/${id}`)).body;
    assert.ok(got.transcript.some((e) => e.type === "assistant_text" && e.text === "Echo: persist me"));

    const w = openWs(second.port, id);
    await w.opened;
    const replay = await w.waitFor((e) => e.type === "result");
    assert.equal(replay.model, "fake-model");
    assert.equal(replay.total_cost_usd, 0.0123);
    assert.equal(replay.usage.input_tokens, 10);
    assert.ok(w.events.some((e) => e.type === "user" && e.text === "persist me"));
    assert.equal((await call2("POST", `/api/sessions/${id}/send`, { text: "after restart" })).status, 202);
    const resumed = await w.waitFor((e) => e.type === "result" && e.seq > replay.seq);
    assert.equal(resumed.model, "claude-haiku-5-5");
    const argv = JSON.parse(fs.readFileSync(t.argvFile, "utf8"));
    assert.equal(argv[argv.indexOf("--model") + 1], "claude-haiku-5-5");
    assert.equal(argv[argv.indexOf("--permission-mode") + 1], "plan");
    assert.equal(argv[argv.indexOf("--resume") + 1], list[0].claudeSessionId);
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
    const u = await call("POST", `/api/sessions/${id}/unarchive`);
    assert.equal(u.status, 200);
    assert.equal(u.body.archived, false);
    await call("POST", `/api/sessions/${id}/archive`);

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

test("PATCH settings apply to the next idle turn and unchanged settings reuse the process", async () => {
  const t = await setup();
  const call = t.api(t.port);
  try {
    const id = (await call("POST", "/api/sessions", { cwd: t.cwd, prompt: "hello" })).body.id;
    const original = await waitStatus(call, id, "idle");
    const w = openWs(t.port, id);
    await w.opened;
    let result = await w.waitFor((e) => e.type === "result");
    for (const [model, mode] of [
      ["claude-opus-5-5", "bypassPermissions"],
      ["claude-sonnet-5-5", "default"],
      ["claude-haiku-5-5", "plan"],
    ]) {
      const patched = await call("PATCH", `/api/sessions/${id}`, { model, mode });
      assert.equal(patched.status, 200);
      assert.equal(patched.body.model, model);
      assert.equal(patched.body.mode, mode);
      const saved = JSON.parse(fs.readFileSync(path.join(t.sessionsDir, `${id}.json`), "utf8"));
      assert.equal(saved.model, model);
      assert.equal(saved.mode, mode);
      assert.equal((await call("POST", `/api/sessions/${id}/send`, { text: model })).status, 202);
      result = await w.waitFor((e) => e.type === "result" && e.seq > result.seq);
      assert.equal(result.model, model);
      await waitStatus(call, id, "idle");
      const argv = JSON.parse(fs.readFileSync(t.argvFile, "utf8"));
      assert.equal(argv[argv.indexOf("--model") + 1], model);
      assert.equal(argv[argv.indexOf("--permission-mode") + 1], mode);
      assert.equal(argv[argv.indexOf("--resume") + 1], original.claudeSessionId);
      assert.equal(argv.includes("--allow-dangerously-skip-permissions"), mode === "bypassPermissions");
    }
    assert.equal((await call("PATCH", `/api/sessions/${id}`, { model: "claude-haiku-5-5", mode: "plan" })).status, 200);
    await call("POST", `/api/sessions/${id}/send`, { text: "explicit model" });
    result = await w.waitFor((e) => e.type === "result" && e.seq > result.seq);
    assert.equal(result.model, "fake-reported-model");
    const spawns = fs.readFileSync(t.argvFile + ".jsonl", "utf8").trim().split("\n");
    assert.equal(spawns.length, 4);
    assert.equal(w.events.some((e) => e.type === "end"), false);
    w.ws.close();
  } finally {
    await cleanup(t, t.server);
  }
});

test("PATCH during a running turn preserves that turn and resumes queued turns with the latest flags", async () => {
  const t = await setup();
  const call = t.api(t.port);
  try {
    const id = (await call("POST", "/api/sessions", { cwd: t.cwd, prompt: "use a tool", model: "claude-opus-5-5" })).body.id;
    const w = openWs(t.port, id);
    await w.opened;
    const permission = await w.waitFor((e) => e.type === "permission_request");
    const originalArgv = fs.readFileSync(t.argvFile, "utf8");
    assert.equal((await call("PATCH", `/api/sessions/${id}`, { model: "claude-sonnet-5-5" })).status, 200);
    const patched = await call("PATCH", `/api/sessions/${id}`, { mode: "bypassPermissions" });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.model, "claude-sonnet-5-5");
    assert.equal(patched.body.busy, true);
    assert.equal(patched.body.status, "waiting");
    for (const text of ["next turn", "last turn"]) {
      const sent = await call("POST", `/api/sessions/${id}/send`, { text });
      assert.equal(sent.status, 202);
      assert.equal(sent.body.queued, true);
    }
    assert.equal(fs.readFileSync(t.argvFile, "utf8"), originalArgv);
    assert.equal((await call("POST", `/api/sessions/${id}/permission`, { requestId: permission.requestId, allow: true })).status, 200);
    const first = await w.waitFor((e) => e.type === "result");
    assert.equal(first.model, "claude-opus-5-5");
    assert.equal(first.isError, false);
    const second = await w.waitFor((e) => e.type === "result" && e.seq > first.seq);
    const third = await w.waitFor((e) => e.type === "result" && e.seq > second.seq);
    assert.equal(second.model, "claude-sonnet-5-5");
    assert.equal(third.model, "claude-sonnet-5-5");
    assert.deepEqual(w.events.filter((e) => e.type === "user").map((e) => e.text), ["use a tool", "next turn", "last turn"]);
    assert.equal(w.events.some((e) => e.type === "end"), false);
    const spawns = fs.readFileSync(t.argvFile + ".jsonl", "utf8").trim().split("\n").map(JSON.parse);
    assert.equal(spawns.length, 2);
    assert.equal(spawns[1][spawns[1].indexOf("--permission-mode") + 1], "bypassPermissions");
    assert.equal(spawns[1][spawns[1].indexOf("--resume") + 1], first.claudeSessionId);
    w.ws.close();
  } finally {
    await cleanup(t, t.server);
  }
});

for (const [name, env] of [
  ["exit 1 on EOF", { FAKE_CLAUDE_EOF_EXIT_CODE: "1" }],
  ["linger after EOF", { FAKE_CLAUDE_LINGER_ON_EOF: "1" }],
  ["no Claude session ID", { FAKE_CLAUDE_OMIT_SESSION_ID: "1" }],
]) {
  test(`settings restart preserves every queued turn: ${name}`, async () => {
    const t = await setup(env);
    const call = t.api(t.port);
    try {
      const id = (await call("POST", "/api/sessions", { cwd: t.cwd, prompt: "use a tool" })).body.id;
      const w = openWs(t.port, id);
      await w.opened;
      const permission = await w.waitFor((e) => e.type === "permission_request");
      const original = (await call("GET", `/api/sessions/${id}`)).body.session;
      assert.equal((await call("PATCH", `/api/sessions/${id}`, { model: "claude-haiku-5-5", mode: "plan" })).status, 200);
      for (const text of ["next turn", "last turn"]) {
        const sent = await call("POST", `/api/sessions/${id}/send`, { text });
        assert.equal(sent.status, 202);
        assert.equal(sent.body.queued, true);
      }
      await call("POST", `/api/sessions/${id}/permission`, { requestId: permission.requestId, allow: true });
      const first = await w.waitFor((e) => e.type === "result");
      const second = await w.waitFor((e) => e.type === "result" && e.seq > first.seq);
      const third = await w.waitFor((e) => e.type === "result" && e.seq > second.seq);
      assert.equal(second.model, "claude-haiku-5-5");
      assert.equal(third.model, "claude-haiku-5-5");
      const session = await waitStatus(call, id, "idle");
      assert.equal(session.queued, 0);
      assert.deepEqual(w.events.filter((e) => e.type === "user").map((e) => e.text), ["use a tool", "next turn", "last turn"]);
      assert.deepEqual(w.events.filter((e) => e.type === "assistant_text").map((e) => e.text), ["Echo: use a tool", "Echo: next turn", "Echo: last turn"]);
      assert.equal(w.events.some((e) => e.type === "end" || e.type === "error"), false);
      const spawns = fs.readFileSync(t.argvFile + ".jsonl", "utf8").trim().split("\n").map(JSON.parse);
      assert.equal(spawns.length, 2);
      assert.equal(spawns[1][spawns[1].indexOf("--model") + 1], "claude-haiku-5-5");
      assert.equal(spawns[1][spawns[1].indexOf("--permission-mode") + 1], "plan");
      if (env.FAKE_CLAUDE_OMIT_SESSION_ID) {
        assert.equal(original.claudeSessionId, null);
        assert.equal(spawns[1].includes("--resume"), false);
        assert.match(session.note, /new conversation.*session ID/i);
        const saved = JSON.parse(fs.readFileSync(path.join(t.sessionsDir, `${id}.json`), "utf8"));
        assert.equal(saved.note, session.note);
      } else {
        assert.ok(original.claudeSessionId);
        assert.equal(spawns[1][spawns[1].indexOf("--resume") + 1], original.claudeSessionId);
      }
      w.ws.close();
    } finally {
      await cleanup(t, t.server);
    }
  });
}

test("create validates the same model and mode choices as PATCH", async () => {
  const t = await setup();
  const call = t.api(t.port);
  try {
    for (const settings of [
      ...["Opus", "claude-opus-5-5 ", "", null, 42, [], {}].map((model) => ({ model })),
      ...["bypass", "Plan", "", null, 42, [], {}].map((mode) => ({ mode })),
    ]) {
      assert.equal((await call("POST", "/api/sessions", { cwd: t.cwd, prompt: "hello", ...settings })).status, 400, JSON.stringify(settings));
    }
    assert.equal((await call("GET", "/api/sessions")).body.sessions.length, 0);
    assert.equal(fs.existsSync(t.argvFile), false);
    for (const [model, mode] of [
      [undefined, undefined],
      ["opus", "acceptEdits"],
      ["claude-opus-5-5", "bypassPermissions"],
      ["claude-sonnet-5-5", "default"],
      ["claude-haiku-5-5", "plan"],
    ]) {
      const created = await call("POST", "/api/sessions", { cwd: t.cwd, prompt: "hello", model, mode });
      assert.equal(created.status, 201);
      await waitStatus(call, created.body.id, "idle");
    }
  } finally {
    await cleanup(t, t.server);
  }
});

test("PATCH rejects invalid settings with 400 without partially changing the session", async () => {
  const t = await setup();
  const call = t.api(t.port);
  try {
    const id = (await call("POST", "/api/sessions", { cwd: t.cwd, prompt: "hello", model: "claude-opus-5-5" })).body.id;
    const before = await waitStatus(call, id, "idle");
    const saved = fs.readFileSync(path.join(t.sessionsDir, `${id}.json`), "utf8");
    const invalid = [
      ...["Opus", "claude-opus-5-5 ", "", null, 42, [], {}].map((model) => ({ model })),
      ...["bypass", "Plan", "", null, 42, [], {}].map((mode) => ({ mode })),
      { title: "changed", model: "claude-sonnet-5-5", mode: "bad" },
      { model: "claude-sonnet-5-5", title: "" },
      { arbitrary: true }, [], null,
    ];
    for (const patch of invalid) {
      assert.equal((await call("PATCH", `/api/sessions/${id}`, patch)).status, 400, JSON.stringify(patch));
    }
    assert.deepEqual((await call("GET", `/api/sessions/${id}`)).body.session, before);
    assert.equal(fs.readFileSync(path.join(t.sessionsDir, `${id}.json`), "utf8"), saved);
    assert.equal((await call("PATCH", "/api/sessions/missing", { model: "claude-haiku-5-5" })).status, 404);
  } finally {
    await cleanup(t, t.server);
  }
});

function seed(t, dir, id, meta) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ id, cwd: t.cwd, model: null, mode: "default", title: id, archived: false, ...meta }));
}

test("a chat that was mid-turn when the server closed resumes by itself", async () => {
  const t = await setup();
  let second;
  try {
    const dir = path.join(t.root, "seeded");
    seed(t, dir, "mid", { status: "running", claudeSessionId: "sess-1", queue: ["queued one"] });
    second = await t.start(dir);
    const call = t.api(second.port);
    await waitStatus(call, "mid", "idle");
    await sleep(300);
    const got = (await call("GET", "/api/sessions/mid")).body;
    assert.equal(got.session.note, "Canopy was closed during this turn; resumed.");
    const users = got.transcript.filter((e) => e.type === "user").map((e) => e.text);
    assert.deepEqual(users, ["Canopy closed while you were working. Continue where you left off.", "queued one"]);
    const argv = JSON.parse(fs.readFileSync(t.argvFile, "utf8"));
    assert.equal(argv[argv.indexOf("--resume") + 1], "sess-1");
  } finally {
    await cleanup(t, ...[t.server, second?.server].filter(Boolean));
  }
});

test("idle and never-started chats are stopped with plain notes", async () => {
  const t = await setup();
  let second;
  try {
    const dir = path.join(t.root, "seeded");
    seed(t, dir, "idle", { status: "idle", claudeSessionId: "sess-2" });
    seed(t, dir, "fresh", { status: "starting", claudeSessionId: null });
    second = await t.start(dir);
    const list = (await t.api(second.port)("GET", "/api/sessions")).body.sessions;
    const by = Object.fromEntries(list.map((s) => [s.id, s]));
    assert.equal(by.idle.status, "stopped");
    assert.equal(by.idle.note, "Resumes on your next message.");
    assert.equal(by.fresh.status, "stopped");
    assert.equal(by.fresh.note, "Canopy closed before this chat started; it cannot be resumed.");
  } finally {
    await cleanup(t, ...[t.server, second?.server].filter(Boolean));
  }
});

// ---- child lifecycle (direct manager) ----
const SLOW = path.join(path.dirname(FAKE), "slow-codex.mjs");

function direct(opts = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aw-life-"));
  const dir = path.join(root, "sessions");
  const cwd = path.join(root, "work");
  fs.mkdirSync(cwd);
  const argvFile = path.join(root, "argv.json");
  const m = createSessionManager({ dir, command: [process.execPath, FAKE], env: { FAKE_CLAUDE_ARGV_FILE: argvFile }, engineCommands: { codex: [process.execPath, SLOW] }, ...opts });
  return { root, dir, cwd, argvFile, m };
}
const until = async (fn, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(25); } throw new Error("timeout"); };
const pidDead = (pid) => { try { process.kill(pid, 0); return false; } catch { return true; } };

test("a transcript or meta write failure does not take the manager down", async () => {
  const t = direct();
  const quiet = console.error;
  console.error = () => {};
  try {
    const { id } = t.m.create({ cwd: t.cwd, prompt: "hello" });
    await until(() => t.m.get(id).session.status === "idle");
    await t.m.shutdown();
    fs.rmSync(path.join(t.dir, `${id}.jsonl`));
    fs.mkdirSync(path.join(t.dir, `${id}.jsonl`));
    fs.rmSync(path.join(t.dir, `${id}.json`));
    fs.mkdirSync(path.join(t.dir, `${id}.json`));
    const before = t.m.get(id).transcript.length;
    t.m.update(id, { title: "still works" });
    t.m.send(id, "after the disk broke");
    await until(() => t.m.get(id).transcript.some((e) => e.type === "user" && e.text === "after the disk broke"));
    assert.ok(t.m.get(id).transcript.length > before);
    assert.equal(t.m.get(id).session.title, "still works");
  } finally {
    console.error = quiet;
    await t.m.shutdown();
    rmBestEffort(t.root);
  }
});

test("install-server.ps1 restarts the task far more than three times", () => {
  const ps = fs.readFileSync(path.join(path.dirname(FAKE), "..", "..", "deploy", "install-server.ps1"), "utf8");
  assert.match(ps, /-RestartCount 999\b/);
});

test("shutdown kills a live Claude child and a turn child, and records pids while running", async () => {
  const t = direct();
  try {
    const a = t.m.create({ cwd: t.cwd, prompt: "one" });
    await until(() => t.m.get(a.id).session.status === "idle");
    const pidA = t.m.get(a.id).session.pid;
    assert.ok(pidA > 0);
    const b = t.m.create({ cwd: t.cwd, model: "gpt-6-luna", prompt: "two" });
    const pidB = t.m.get(b.id).session.pid;
    assert.ok(pidB > 0);
    await t.m.shutdown();
    assert.ok(pidDead(pidA), "claude child is gone");
    assert.ok(pidDead(pidB), "codex child is gone");
    assert.equal(t.m.get(a.id).session.pid, undefined);
  } finally {
    await t.m.shutdown();
    rmBestEffort(t.root);
  }
});

test("a chat whose old process is still running is not resumed on boot", async () => {
  const t = direct();
  let m;
  const helper = spawn(process.execPath, ["-e", "setTimeout(()=>{},60000)"], { stdio: "ignore" });
  try {
    fs.mkdirSync(t.dir, { recursive: true });
    fs.writeFileSync(path.join(t.dir, "orph.json"), JSON.stringify({ id: "orph", cwd: t.cwd, model: null, mode: "default", title: "orph", archived: false, status: "running", claudeSessionId: "sess-9", pid: helper.pid }));
    fs.writeFileSync(path.join(t.dir, "dead.json"), JSON.stringify({ id: "dead", cwd: t.cwd, model: null, mode: "default", title: "dead", archived: false, status: "running", claudeSessionId: "sess-8", pid: 2147483000 }));
    m = createSessionManager({ dir: t.dir, command: [process.execPath, FAKE], env: { FAKE_CLAUDE_ARGV_FILE: t.argvFile } });
    await until(() => m.get("dead").session.note === "Canopy was closed during this turn; resumed.");
    await until(() => fs.existsSync(t.argvFile + ".jsonl"), 15000);
    await sleep(300);
    assert.equal(m.get("orph").session.note, "Still running from before Canopy restarted; resumes on your next message.");
    assert.equal(m.get("orph").session.status, "stopped");
    const spawns = fs.readFileSync(t.argvFile + ".jsonl", "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(spawns.length, 1, "only the dead-pid chat spawned");
    assert.equal(spawns[0][spawns[0].indexOf("--resume") + 1], "sess-8");
    assert.equal(pidDead(helper.pid), false, "the old process was not killed");
  } finally {
    helper.kill();
    await m?.shutdown();
    rmBestEffort(t.root);
  }
});

test("stop then an immediate send finishes idle with no error from the killed turn", async () => {
  const t = direct();
  try {
    const { id } = t.m.create({ cwd: t.cwd, model: "gpt-6-luna", prompt: "first" });
    await until(() => t.m.get(id).session.pid);
    t.m.stop(id);
    t.m.send(id, "second");
    await until(() => t.m.get(id).session.status === "idle", 8000);
    await sleep(300);
    const types = t.m.get(id).transcript.map((e) => e.type);
    assert.ok(!types.includes("error"), types.join(","));
    assert.equal(t.m.get(id).session.status, "idle");
    assert.equal(t.m.get(id).transcript.filter((e) => e.type === "result").length, 1);
  } finally {
    await t.m.shutdown();
    rmBestEffort(t.root);
  }
});

test("a chat on another machine spawns claude through ssh", async () => {
  const { createSessionManager } = await import("./sessions.mjs");
  const { EventEmitter } = await import("node:events");
  const { PassThrough } = await import("node:stream");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aw-remote-"));
  const calls = [];
  const spawnFn = (file, args, opts) => {
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), pid: 2147483001, exitCode: null, signalCode: null, kill() { this.exitCode = 0; setImmediate(() => this.emit("close", 0, null)); } });
    calls.push({ file, args, opts });
    return child;
  };
  const machines = [{ name: "A", local: true }, { name: "B", local: false, ssh: "josh@stream-pc" }];
  const mgr = createSessionManager({ dir: path.join(root, "s"), machines: () => machines, spawnFn, command: ["claude-local"] });
  try {
    const remote = mgr.create({ host: "B", cwd: "C:/Users/josh/My Repo", prompt: "hi", mode: "default" });
    assert.equal(remote.host, "B");
    assert.equal(calls[0].file, "ssh");
    const ssh = calls[0].args;
    assert.deepEqual([ssh[0], ssh.at(-2)], ["-T", "josh@stream-pc"]);
    assert.ok(ssh.join(" ").includes("BatchMode=yes") && ssh.join(" ").includes("ConnectTimeout=15"));
    assert.ok(ssh.at(-1).startsWith(["cd /d \"C:", "Users", "josh", "My Repo\" && claude --output-format stream-json "].join(String.fromCharCode(92))));
    assert.equal(calls[0].opts.cwd, undefined);

    const attRoot = path.join(root, "attachments");
    const attachments = createAttachmentStore({ root: attRoot, sessions: { has: () => true } });
    const withAtt = createSessionManager({ dir: path.join(root, "s2"), machines: () => machines, spawnFn, command: ["claude-local"], attachments });
    const local = withAtt.create({ cwd: root, prompt: "hi" });
    assert.equal(local.host, "A");
    assert.equal(calls[1].file, "claude-local");
    assert.equal(calls[1].opts.cwd, root);
    assert.ok(calls[1].args.includes("--add-dir"));
    const remoteAtt = withAtt.create({ host: "B", cwd: "C:/Users/josh/My Repo", prompt: "hi" });
    assert.equal(remoteAtt.host, "B");
    assert.ok(!calls[2].args.at(-1).includes("--add-dir"));
    await withAtt.shutdown();

    assert.throws(() => mgr.create({ host: "B", cwd: "C:/x", prompt: "hi", model: "gpt-5" }), { status: 409 });
    assert.throws(() => mgr.create({ host: "Z", cwd: "C:/x", prompt: "hi" }), { status: 400 });
    assert.throws(() => mgr.create({ host: "B", cwd: 'C:/x" && del *', prompt: "hi" }), { status: 400 });
  } finally {
    await mgr.shutdown();
    rmBestEffort(root);
  }
});

test("a chat gets the connector env of the device that started it, never over ssh", async () => {
  const { createSessionManager } = await import("./sessions.mjs");
  const { EventEmitter } = await import("node:events");
  const { PassThrough } = await import("node:stream");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aw-devenv-"));
  const calls = [];
  const spawnFn = (file, args, opts) => {
    calls.push({ file, opts });
    return Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), pid: 2147483002, exitCode: null, signalCode: null, kill() { this.exitCode = 0; setImmediate(() => this.emit("close", 0, null)); } });
  };
  const keys = { local: "lin_api_mine", abc: "lin_api_theirs" };
  process.env.LINEAR_API_KEY = "lin_api_host";
  const machines = [{ name: "A", local: true }, { name: "B", local: false, ssh: "josh@stream-pc" }];
  const mgr = createSessionManager({ dir: path.join(root, "s"), machines: () => machines, spawnFn, command: ["claude-local"],
    connectorEnv: (device = "local") => ({ LINEAR_API_KEY: keys[device] }) });
  try {
    mgr.create({ cwd: root, prompt: "hi" });
    mgr.create({ cwd: root, prompt: "hi", device: "abc" });
    mgr.create({ cwd: root, prompt: "hi", device: "nokey" });
    mgr.create({ host: "B", cwd: "C:/x", prompt: "hi" });
    assert.deepEqual(calls.map((c) => c.opts.env.LINEAR_API_KEY), ["lin_api_mine", "lin_api_theirs", undefined, undefined]);
  } finally {
    delete process.env.LINEAR_API_KEY;
    await mgr.shutdown();
    rmBestEffort(root);
  }
});

for (const mode of SESSION_MODES) {
  for (const allow of [true, false]) {
    test(`approval in ${mode} mode (allow ${allow}) carries toolUseId`, async () => {
      const t = await setup();
      const call = t.api(t.port);
      try {
        const created = await call("POST", "/api/sessions", { cwd: t.cwd, prompt: "run a tool", mode });
        assert.equal(created.status, 201);
        const id = created.body.id;
        const w = openWs(t.port, id);
        await w.opened;
        const perm = await w.waitFor((e) => e.type === "permission_request");
        assert.ok(perm.toolUseId);
        const view = await waitStatus(call, id, "waiting");
        assert.equal(view.pending[0].toolUseId, perm.toolUseId);
        const r = await call("POST", `/api/sessions/${id}/permission`, { requestId: perm.requestId, allow });
        assert.equal(r.status, 200);
        const resp = await w.waitFor((e) => e.type === "permission_response");
        assert.equal(resp.allow, allow);
        await w.waitFor((e) => e.type === "result");
        const argv = JSON.parse(fs.readFileSync(t.argvFile, "utf8"));
        assert.equal(argv[argv.indexOf("--permission-mode") + 1], mode);
        w.ws.close();
      } finally {
        await cleanup(t, t.server);
      }
    });
  }
}

// ---- bug hunt 2026-11-06 ----

test("a chat stopped by a restart gets a stopped status in its transcript and keeps its queue", async () => {
  const t = direct();
  let m;
  const helper = spawn(process.execPath, ["-e", "setTimeout(()=>{},60000)"], { stdio: "ignore" });
  try {
    fs.mkdirSync(t.dir, { recursive: true });
    const meta = { cwd: t.cwd, model: null, mode: "default", archived: false, status: "running", claudeSessionId: "sess-r", last: "2026-11-01T00:00:00.000Z" };
    fs.writeFileSync(path.join(t.dir, "busy.json"), JSON.stringify({ id: "busy", title: "busy", ...meta }));
    fs.writeFileSync(path.join(t.dir, "busy.jsonl"), JSON.stringify({ seq: 1, ts: meta.last, type: "status", status: "running", busy: true }) + "\n");
    fs.writeFileSync(path.join(t.dir, "orph.json"), JSON.stringify({ id: "orph", title: "orph", ...meta, pid: helper.pid, queue: ["still wanted"] }));
    m = createSessionManager({ dir: t.dir, command: [process.execPath, FAKE], autoResume: false });
    const last = m.get("busy").transcript.at(-1);
    assert.deepEqual([last.type, last.status, last.busy], ["status", "stopped", false]);
    assert.equal(m.get("busy").session.last, meta.last, "the restart does not move the chat to the top");
    assert.equal(m.get("orph").session.queued, 1);
  } finally {
    helper.kill();
    await m?.shutdown();
    rmBestEffort(t.root);
  }
});

test("a message sent right after Stop is delivered once the old process exits", async () => {
  const t = direct();
  try {
    const { id } = t.m.create({ cwd: t.cwd, prompt: "first" });
    await until(() => t.m.get(id).session.status === "idle");
    t.m.stop(id);
    assert.deepEqual(t.m.send(id, "after stop"), { queued: true });
    await until(() => t.m.get(id).transcript.some((e) => e.type === "user" && e.text === "after stop"));
    await until(() => t.m.get(id).session.status === "idle");
    assert.ok(!t.m.get(id).transcript.some((e) => e.type === "error"));
  } finally {
    await t.m.shutdown();
    rmBestEffort(t.root);
  }
});

test("delete stops the Claude process and everything it started", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aw-tree-"));
  const pidFile = path.join(root, "grandchild.pid");
  const script = `const { spawn } = require("node:child_process"); const g = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { stdio: "ignore" }); require("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(g.pid)); process.stdin.resume();`;
  fs.writeFileSync(path.join(root, "tree.cjs"), script);
  const m = createSessionManager({ dir: path.join(root, "s"), command: [process.execPath, path.join(root, "tree.cjs")] });
  let grand;
  try {
    const { id } = m.create({ cwd: root, prompt: "hi" });
    grand = Number(await until(() => fs.existsSync(pidFile) && fs.readFileSync(pidFile, "utf8")));
    m.remove(id);
    await until(() => pidDead(grand), 8000);
  } finally {
    if (grand && !pidDead(grand)) process.kill(grand);
    await m.shutdown();
    rmBestEffort(root);
  }
});

test("a Cursor turn gets its prompt on stdin, never on the command line", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aw-cursor-"));
  const argvFile = path.join(root, "argv.json");
  const script = `let t = ""; process.stdin.on("data", (d) => { t += d; }); process.stdin.on("end", () => { require("node:fs").writeFileSync(${JSON.stringify(argvFile)}, JSON.stringify(process.argv.slice(1))); const out = (o) => process.stdout.write(JSON.stringify(o) + String.fromCharCode(10)); out({ type: "system", subtype: "init", session_id: "c1" }); out({ type: "result", result: t, session_id: "c1" }); });`;
  fs.writeFileSync(path.join(root, "cursor.cjs"), script);
  const m = createSessionManager({ dir: path.join(root, "s"), engineCommands: { cursor: [process.execPath, path.join(root, "cursor.cjs")] } });
  try {
    const long = "x".repeat(40_000);
    const { id } = m.create({ cwd: root, model: "composer-2.5", prompt: long });
    await until(() => m.get(id).session.status === "idle", 8000);
    assert.equal(m.get(id).transcript.find((e) => e.type === "result").text, long);
    assert.ok(!JSON.parse(fs.readFileSync(argvFile, "utf8")).includes(long));
  } finally {
    await m.shutdown();
    rmBestEffort(root);
  }
});

test("a Claude command that is a Windows .cmd shim starts", { skip: process.platform !== "win32" }, async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aw-shim-"));
  const shim = path.join(root, "claude.cmd");
  fs.writeFileSync(shim, `@"${process.execPath}" "${FAKE}" %*\r\n`);
  const m = createSessionManager({ dir: path.join(root, "s"), command: [shim] });
  try {
    const { id } = m.create({ cwd: root, prompt: "hello" });
    await until(() => m.get(id).session.status === "idle", 8000);
    assert.ok(m.get(id).transcript.some((e) => e.type === "result"));
  } finally {
    await m.shutdown();
    rmBestEffort(root);
  }
});

test("a torn last transcript line does not swallow the next event", () => {
  const t = direct();
  try {
    fs.mkdirSync(t.dir, { recursive: true });
    fs.writeFileSync(path.join(t.dir, "torn.json"), JSON.stringify({ id: "torn", cwd: t.cwd, model: null, mode: "default", title: "torn", archived: false, status: "stopped", claudeSessionId: "s" }));
    fs.writeFileSync(path.join(t.dir, "torn.jsonl"), JSON.stringify({ seq: 1, ts: "2026-11-01T00:00:00.000Z", type: "user", text: "hi" }) + "\n{\"seq\":2,\"ts\":\"2026-11-0");
    const m = createSessionManager({ dir: t.dir, command: [process.execPath, FAKE] });
    m.update("torn", { title: "renamed" });
    const fresh = createSessionManager({ dir: t.dir, command: [process.execPath, FAKE] });
    assert.ok(fresh.get("torn").transcript.some((e) => e.type === "title" && e.title === "renamed"));
  } finally {
    rmBestEffort(t.root);
  }
});

test("messages sent after the Claude process closed its input are delivered in order on a fresh one", async () => {
  const children = [];
  const t = direct({ spawnFn: (...a) => { const c = spawn(...a); children.push(c); return c; } });
  try {
    const { id } = t.m.create({ cwd: t.cwd, prompt: "first" });
    await until(() => t.m.get(id).session.status === "idle");
    children[0].stdin.destroy();
    assert.deepEqual(t.m.send(id, "late one"), { queued: true });
    assert.deepEqual(t.m.send(id, "late two"), { queued: true });
    await until(() => t.m.get(id).transcript.filter((e) => e.type === "result").length === 3);
    const asks = t.m.get(id).transcript.filter((e) => e.type === "user").map((e) => e.text);
    assert.deepEqual(asks, ["first", "late one", "late two"]);
    assert.equal(children.length, 2);
  } finally {
    await t.m.shutdown();
    rmBestEffort(t.root);
  }
});

test("steer writes to the running Claude process; effort and fast restart it with flags on the next turn", async () => {
  const t = await setup();
  const call = t.api(t.port);
  try {
    const id = (await call("POST", "/api/sessions", { cwd: t.cwd, prompt: "hello" })).body.id;
    await waitStatus(call, id, "idle");
    await call("POST", `/api/sessions/${id}/send`, { text: "slow one" });
    const b = await call("POST", `/api/sessions/${id}/send`, { text: "now", steer: true });
    assert.deepEqual(b.body, { queued: false, steered: true });
    await waitStatus(call, id, "idle");
    const tr = (await call("GET", `/api/sessions/${id}`)).body.transcript;
    const lastResult = tr.findLastIndex((e) => e.type === "result");
    assert.ok(tr.slice(tr.findLastIndex((e, i) => i < lastResult && e.type === "result"), lastResult).some((e) => e.type === "status" && e.status === "running"), "steered reply shows as running");
    assert.equal((await call("GET", `/api/sessions/${id}`)).body.session.queued, 0);
    assert.equal((await call("PATCH", `/api/sessions/${id}`, { effort: "xhigh", fast: true })).status, 200);
    assert.equal((await call("PATCH", `/api/sessions/${id}`, { effort: "huge" })).status, 400);
    await call("POST", `/api/sessions/${id}/send`, { text: "again" });
    await waitStatus(call, id, "idle");
    const argv = JSON.parse(fs.readFileSync(t.argvFile, "utf8"));
    assert.equal(argv[argv.indexOf("--effort") + 1], "xhigh");
    assert.equal(argv[argv.indexOf("--settings") + 1], '{"fastMode":true}');
  } finally {
    await cleanup(t, t.server);
  }
});

test("get with tail 0 returns an empty transcript", async () => {
  const t = await setup();
  try {
    const call = t.api(t.port);
    const id = (await call("POST", "/api/sessions", { cwd: t.cwd, prompt: "hello" })).body.id;
    await waitStatus(call, id, "idle");
    const m = t.server.sessions;
    assert.ok(m.get(id).transcript.length > 0);
    const zero = m.get(id, 0);
    assert.deepEqual(zero.transcript, []);
    assert.equal(zero.session.id, id);
  } finally {
    await cleanup(t, t.server);
  }
});

test("a send to a chat whose old process is still running ends it first, then resumes once", async () => {
  const t = direct();
  const helper = spawn(process.execPath, ["-e", "setTimeout(()=>{},60000)"], { stdio: "ignore", detached: true });
  let m;
  try {
    fs.mkdirSync(t.dir, { recursive: true });
    fs.writeFileSync(path.join(t.dir, "orph.json"), JSON.stringify({ id: "orph", cwd: t.cwd, model: null, mode: "default", title: "orph", archived: false, status: "running", claudeSessionId: "sess-9", pid: helper.pid, pidAt: Date.now() }));
    m = createSessionManager({ dir: t.dir, command: [process.execPath, FAKE], env: { FAKE_CLAUDE_ARGV_FILE: t.argvFile } });
    assert.deepEqual(m.send("orph", "hello"), { queued: true });
    await until(() => pidDead(helper.pid));
    await until(() => fs.existsSync(t.argvFile + ".jsonl"));
    await until(() => m.get("orph").transcript.some((e) => e.type === "user" && e.text === "hello"));
    await sleep(300);
    assert.equal(fs.readFileSync(t.argvFile + ".jsonl", "utf8").trim().split("\n").length, 1);
  } finally {
    helper.kill();
    await m?.shutdown();
    rmBestEffort(t.root);
  }
});

test("a send never kills a saved pid that started at another time, since the OS may have reused it", async () => {
  const t = direct();
  const helper = spawn(process.execPath, ["-e", "setTimeout(()=>{},60000)"], { stdio: "ignore", detached: true });
  let m;
  try {
    fs.mkdirSync(t.dir, { recursive: true });
    fs.writeFileSync(path.join(t.dir, "orph.json"), JSON.stringify({ id: "orph", cwd: t.cwd, model: null, mode: "default", title: "orph", archived: false, status: "running", claudeSessionId: "sess-9", pid: helper.pid, pidAt: Date.now() - 3_600_000 }));
    m = createSessionManager({ dir: t.dir, command: [process.execPath, FAKE], env: { FAKE_CLAUDE_ARGV_FILE: t.argvFile } });
    m.send("orph", "hello");
    await until(() => m.get("orph").transcript.some((e) => e.type === "user" && e.text === "hello"));
    assert.equal(pidDead(helper.pid), false);
  } finally {
    helper.kill();
    await m?.shutdown();
    rmBestEffort(t.root);
  }
});

test("a send to a chat whose old pid cannot be checked waits for that process to exit, then resumes", async () => {
  const t = direct();
  const helper = spawn(process.execPath, ["-e", "setTimeout(()=>{},60000)"], { stdio: "ignore", detached: true });
  let m;
  try {
    fs.mkdirSync(t.dir, { recursive: true });
    fs.writeFileSync(path.join(t.dir, "orph.json"), JSON.stringify({ id: "orph", cwd: t.cwd, model: null, mode: "default", title: "orph", archived: false, status: "running", claudeSessionId: "sess-9", pid: helper.pid }));
    m = createSessionManager({ dir: t.dir, command: [process.execPath, FAKE], env: { FAKE_CLAUDE_ARGV_FILE: t.argvFile } });
    assert.deepEqual(m.send("orph", "hello"), { queued: true });
    await sleep(500);
    assert.equal(pidDead(helper.pid), false);
    assert.equal(fs.existsSync(t.argvFile + ".jsonl"), false);
    helper.kill();
    await until(() => m.get("orph").transcript.some((e) => e.type === "user" && e.text === "hello"));
  } finally {
    helper.kill();
    await m?.shutdown();
    rmBestEffort(t.root);
  }
});

test("a Codex send right after Stop waits for the stopped child to close", async () => {
  const t = direct();
  try {
    const { id } = t.m.create({ cwd: t.cwd, model: "gpt-6-luna", prompt: "first" });
    await until(() => t.m.get(id).session.pid);
    const oldPid = t.m.get(id).session.pid;
    t.m.stop(id);
    assert.deepEqual(t.m.send(id, "second"), { queued: true });
    await until(() => t.m.get(id).transcript.some((e) => e.type === "user" && e.text === "second"));
    assert.ok(pidDead(oldPid), "the stopped child had closed before the next turn started");
    await until(() => t.m.get(id).session.status === "idle", 8000);
  } finally {
    await t.m.shutdown();
    rmBestEffort(t.root);
  }
});

test("attachment-only skip on Codex leaves the chat idle and drains the queue", async () => {
  const attRoot = fs.mkdtempSync(path.join(os.tmpdir(), "aw-attcodex-"));
  const attachments = createAttachmentStore({ root: attRoot, sessions: { has: () => true } });
  const t = direct({ attachments });
  try {
    const { id } = t.m.create({ cwd: t.cwd, model: "gpt-6-luna", prompt: "start" });
    await until(() => t.m.get(id).session.status === "idle");
    const up = attachments.upload({ name: "solo.txt", mime: "text/plain", chatId: id, body: Buffer.from("x") });
    fs.rmSync(attachments.findInChat(id, up.id).meta.file, { force: true });
    t.m.send(id, "", { attachments: [up.id] });
    t.m.send(id, "next");
    await until(() => t.m.get(id).transcript.some((e) => e.type === "user" && e.text === "next"));
    await until(() => t.m.get(id).session.status === "idle", 8000);
  } finally {
    await t.m.shutdown();
    rmBestEffort(t.root);
    rmBestEffort(attRoot);
  }
});

test("attachment-only skip drains a queued follow-up turn on Claude", async () => {
  const attRoot = fs.mkdtempSync(path.join(os.tmpdir(), "aw-attqueue-"));
  const attachments = createAttachmentStore({ root: attRoot, sessions: { has: () => true } });
  const t = direct({ attachments });
  try {
    const { id } = t.m.create({ cwd: t.cwd, model: "claude-haiku-5-5", prompt: "start" });
    await until(() => t.m.get(id).transcript.some((e) => e.type === "result"));
    const up = attachments.upload({ name: "solo.txt", mime: "text/plain", chatId: id, body: Buffer.from("x") });
    fs.rmSync(attachments.findInChat(id, up.id).meta.file, { force: true });
    t.m.send(id, "", { attachments: [up.id] });
    t.m.send(id, "still here");
    await until(() => t.m.get(id).transcript.some((e) => e.type === "user" && e.text === "still here"));
    assert.equal(t.m.get(id).session.queued, 0);
  } finally {
    await t.m.shutdown();
    rmBestEffort(t.root);
    rmBestEffort(attRoot);
  }
});

test("attachment-only send after files were removed skips an empty Claude turn", async () => {
  const attRoot = fs.mkdtempSync(path.join(os.tmpdir(), "aw-attgone-"));
  const attachments = createAttachmentStore({ root: attRoot, sessions: { has: () => true } });
  const t = direct({ attachments });
  try {
    const { id } = t.m.create({ cwd: t.cwd, model: "claude-haiku-5-5", prompt: "start" });
    await until(() => t.m.get(id).transcript.some((e) => e.type === "result"));
    const up = attachments.upload({ name: "solo.txt", mime: "text/plain", chatId: id, body: Buffer.from("x") });
    fs.rmSync(attachments.findInChat(id, up.id).meta.file, { force: true });
    t.m.send(id, "", { attachments: [up.id] });
    await until(() => t.m.get(id).transcript.some((e) => e.type === "error" && /attached files were removed/i.test(e.message)));
    assert.equal(t.m.get(id).transcript.filter((e) => e.type === "error" && /no longer available|attached files were removed/i.test(e.message)).length, 1);
    assert.ok(!t.m.get(id).transcript.some((e) => e.type === "user" && !e.text?.trim() && !(e.attachments?.length)));
  } finally {
    await t.m.shutdown();
    rmBestEffort(t.root);
    rmBestEffort(attRoot);
  }
});

test("send with attachments emits user event metadata", async () => {
  const attRoot = fs.mkdtempSync(path.join(os.tmpdir(), "aw-attstore-"));
  const attachments = createAttachmentStore({ root: attRoot, sessions: { has: () => true } });
  const t = direct({ attachments });
  try {
    const { id } = t.m.create({ cwd: t.cwd, model: "claude-haiku-5-5", prompt: "start" });
    await until(() => t.m.get(id).transcript.some((e) => e.type === "result"));
    const up = attachments.upload({ name: "note.txt", mime: "text/plain", chatId: id, body: Buffer.from("hello file") });
    t.m.send(id, "see file", { attachments: [up.id] });
    await until(() => t.m.get(id).transcript.some((e) => e.type === "user" && e.text === "see file" && e.attachments?.length));
    const ev = t.m.transcript(id).find((e) => e.type === "user" && e.text === "see file");
    assert.equal(ev.attachments[0].name, "note.txt");
    assert.equal(ev.attachments[0].kind, "file");
  } finally {
    await t.m.shutdown();
    rmBestEffort(t.root);
    rmBestEffort(attRoot);
  }
});

test("connector env stays out of unattended, bypassPermissions and auto chats", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aw-noenv-"));
  const calls = [];
  const spawnFn = (file, args, opts) => { calls.push(opts.env.LINEAR_API_KEY); return spawn(file, args, opts); };
  const mgr = createSessionManager({ dir: path.join(root, "s"), spawnFn, env: { LINEAR_API_KEY: "from_server_env" }, command: [process.execPath, FAKE], connectorEnv: () => ({ LINEAR_API_KEY: "lin_api_x" }) });
  try {
    mgr.create({ cwd: root, prompt: "hi" });
    mgr.create({ cwd: root, prompt: "hi", mode: "acceptEdits" });
    mgr.create({ cwd: root, prompt: "hi", mode: "bypassPermissions" });
    mgr.create({ cwd: root, prompt: "hi", mode: "auto" });
    mgr.create({ cwd: root, prompt: "hi", unattended: true });
    assert.deepEqual(calls, ["lin_api_x", "lin_api_x", undefined, undefined, undefined]);
  } finally {
    await mgr.shutdown();
    rmBestEffort(root);
  }
});

test("unattended chats unset connector names the server holds even with no saved key", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aw-nokey-"));
  const calls = [];
  const spawnFn = (file, args, opts) => { calls.push(opts.env.LINEAR_API_KEY); return spawn(file, args, opts); };
  const mgr = createSessionManager({ dir: path.join(root, "s"), spawnFn, env: { LINEAR_API_KEY: "from_server_env" }, command: [process.execPath, FAKE], connectorEnv: () => ({}), connectorEnvNames: () => ["LINEAR_API_KEY"] });
  try {
    mgr.create({ cwd: root, prompt: "hi", unattended: true });
    mgr.create({ cwd: root, prompt: "hi" });
    assert.deepEqual(calls, [undefined, "from_server_env"]);
  } finally {
    await mgr.shutdown();
    rmBestEffort(root);
  }
});

test("a default chat switched to bypassPermissions spawns its next turn without connector env", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aw-modeenv-"));
  const calls = [];
  const spawnFn = (file, args, opts) => { calls.push(opts.env.LINEAR_API_KEY); return spawn(file, args, opts); };
  const mgr = createSessionManager({ dir: path.join(root, "s"), spawnFn, command: [process.execPath, FAKE], connectorEnv: () => ({ LINEAR_API_KEY: "lin_api_x" }) });
  try {
    const { id } = mgr.create({ cwd: root, prompt: "one" });
    await until(() => mgr.get(id).session.status === "idle", 8000);
    mgr.update(id, { mode: "bypassPermissions" });
    mgr.send(id, "two");
    await until(() => calls.length >= 2, 8000);
    assert.equal(calls[0], "lin_api_x");
    assert.equal(calls[1], undefined);
  } finally {
    await mgr.shutdown();
    rmBestEffort(root);
  }
});

test("connector env follows the mode on the Codex spawn path too", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aw-codexenv-"));
  const out = path.join(root, "env.txt");
  const script = path.join(root, "codex.cjs");
  fs.writeFileSync(script, `require("node:fs").appendFileSync(${JSON.stringify(out)}, (process.env.LINEAR_API_KEY || "none") + String.fromCharCode(10)); process.stdin.resume();`);
  const mgr = createSessionManager({ dir: path.join(root, "s"), engineCommands: { codex: [process.execPath, script] }, connectorEnv: () => ({ LINEAR_API_KEY: "lin_api_x" }) });
  try {
    const a = mgr.create({ cwd: root, model: "gpt-6-luna", prompt: "hi" });
    const b = mgr.create({ cwd: root, model: "gpt-6-luna", prompt: "hi", mode: "bypassPermissions" });
    await until(() => fs.existsSync(out) && fs.readFileSync(out, "utf8").trim().split("\n").length >= 2, 8000);
    assert.deepEqual(fs.readFileSync(out, "utf8").trim().split("\n").sort(), ["lin_api_x", "none"]);
  } finally {
    await mgr.shutdown();
    rmBestEffort(root);
  }
});

test("an Antigravity turn gets its prompt on stdin, resumes by conversation, and an empty id keeps the saved one", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aw-agy-"));
  const logFile = path.join(root, "calls.jsonl");
  const script = `let t = ""; process.stdin.on("data", (d) => { t += d; }); process.stdin.on("end", () => {
  require("node:fs").appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({ argv: process.argv.slice(2), stdin: t }) + String.fromCharCode(10));
  const out = (o) => process.stdout.write(JSON.stringify(o) + String.fromCharCode(10));
  const bad = t.includes("BAD");
  if (!bad) out({ event: "init", conversation_id: "conv-1", init: { model: "gemini-4-neon-low" } });
  out({ event: "result", result: { conversation_id: bad ? "" : "conv-1", status: bad ? "ERROR" : "SUCCESS", response: bad ? "" : "ok", error: bad ? "boom" : undefined } });
});`;
  fs.writeFileSync(path.join(root, "agy.cjs"), script);
  const m = createSessionManager({ dir: path.join(root, "s"), engineCommands: { antigravity: [process.execPath, path.join(root, "agy.cjs")] } });
  const calls = () => fs.readFileSync(logFile, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  try {
    const long = "y".repeat(40_000);
    const { id } = m.create({ cwd: root, model: "gemini-4-neon-low", mode: "plan", prompt: long });
    await until(() => m.get(id).session.status === "idle", 8000);
    assert.equal(calls()[0].stdin, long);
    assert.ok(!calls()[0].argv.includes(long));
    assert.ok(!calls()[0].argv.includes("-p"));
    assert.deepEqual(calls()[0].argv.slice(-2), ["--mode", "plan"]);
    assert.equal(m.get(id).session.claudeSessionId, "conv-1");
    m.send(id, "BAD");
    await until(() => calls().length === 2 && m.get(id).session.status === "idle", 8000);
    const second = calls()[1].argv;
    assert.deepEqual(second.slice(second.indexOf("--conversation"), second.indexOf("--conversation") + 2), ["--conversation", "conv-1"]);
    assert.equal(m.get(id).session.claudeSessionId, "conv-1");
  } finally {
    await m.shutdown();
    rmBestEffort(root);
  }
});

test("an Antigravity run that dies mid-reply keeps the text it had written", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aw-agy-"));
  const line = JSON.stringify({ event: "step_update", step_update: { conversation_id: "c", step_index: 1, state: "ACTIVE", step_type: "agent_response", text_delta: "half a rep" } });
  fs.writeFileSync(path.join(root, "agy.cjs"), `process.stdin.resume(); process.stdin.on("end", () => { process.stdout.write(${JSON.stringify(line + "\n")}); process.exitCode = 3; });`);
  const m = createSessionManager({ dir: path.join(root, "s"), engineCommands: { antigravity: [process.execPath, path.join(root, "agy.cjs")] } });
  try {
    const { id } = m.create({ cwd: root, model: "gemini-4-neon-low", mode: "plan", prompt: "hi" });
    await until(() => m.get(id).session.status === "error", 8000);
    assert.ok(JSON.stringify(m.get(id).transcript).includes("half a rep"));
  } finally {
    await m.shutdown();
    rmBestEffort(root);
  }
});
