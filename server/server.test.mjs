import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { createServer } from "./server.mjs";
import { runCommand } from "./connectors/cli.mjs";
import { createThemes } from "./themes.mjs";
import { createAuth } from "./auth.mjs";
import { createSetup, localName } from "./setup.mjs";

const listen = (s) => new Promise((r) => s.listen(0, "127.0.0.1", () => r(s.address().port)));
const close = (s) => { s.closeClients(); s.closeAllConnections(); return new Promise((r) => s.close(r)); };
const post = (port, ev, body, host = "MAIN-PC") =>
  fetch(`http://127.0.0.1:${port}/hooks/${ev}`, { method: "POST", headers: { "content-type": "application/json", "x-agent-host": host }, body: JSON.stringify(body) });

test("hooks, state, stream, jsonl, healthz", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const server = createServer({ dataDir: dir });
  const port = await listen(server);
  try {
    const base = { session_id: "s1", cwd: "C:/x/proj" };
    for (const [ev, extra] of [
      ["SessionStart", { source: "startup", model: "m" }],
      ["UserPromptSubmit", { prompt: "do the thing" }],
      ["PreToolUse", { tool_name: "Bash", tool_input: { command: "ls" }, tool_use_id: "t1" }],
      ["Stop", { last_assistant_message: "done" }],
    ]) {
      const r = await post(port, ev, { ...base, ...extra });
      assert.equal(r.status, 200);
    }
    await server.flush();
    const state = await (await fetch(`http://127.0.0.1:${port}/api/state`)).json();
    const ses = state.sessions["MAIN-PC:s1"];
    assert.equal(ses.status, "idle");
    assert.equal(ses.ask, "do the thing");

    const ac = new AbortController();
    const sse = await fetch(`http://127.0.0.1:${port}/api/stream`, { signal: ac.signal });
    const { value } = await sse.body.getReader().read();
    ac.abort();
    assert.match(new TextDecoder().decode(value), /^event: state\ndata: /);

    const lines = fs.readdirSync(dir).flatMap((f) => fs.readFileSync(path.join(dir, f), "utf8").split("\n").filter(Boolean));
    assert.equal(lines.length, 4);

    const hz = await (await fetch(`http://127.0.0.1:${port}/healthz`)).json();
    assert.equal(hz.ok, true);
    assert.equal(hz.sessions, 1);
    assert.equal(typeof hz.version, "string");

    const evs = await (await fetch(`http://127.0.0.1:${port}/api/events?limit=2`)).json();
    assert.equal(evs.length, 2);
  } finally {
    await close(server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("disallowed address gets 403", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const server = createServer({ dataDir: dir, allow: () => false });
  const port = await listen(server);
  try {
    assert.equal((await fetch(`http://127.0.0.1:${port}/healthz`)).status, 403);
    assert.equal((await post(port, "Stop", {})).status, 403);
  } finally {
    await close(server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("structured tool_input survives for summary and agent dispatch", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const server = createServer({ dataDir: dir });
  const port = await listen(server);
  try {
    const base = { session_id: "s2", cwd: "C:/x/proj" };
    await post(port, "UserPromptSubmit", { ...base, prompt: "go" });
    await post(port, "PreToolUse", { ...base, tool_name: "Bash", tool_input: { command: "echo hello" }, tool_use_id: "t1" });
    await server.flush();
    let state = await (await fetch(`http://127.0.0.1:${port}/api/state`)).json();
    assert.ok(state.sessions["MAIN-PC:s2"].current_tool.summary.startsWith("Ran echo"));

    const prompt = "Reason: bounded fix\ndo it";
    await post(port, "PreToolUse", { ...base, tool_name: "Agent", tool_use_id: "t2", tool_input: { prompt, description: "desc", subagent_type: "general" } });
    await post(port, "SubagentStart", { ...base, agent_id: "a1", agent_type: "general" });
    await server.flush();
    state = await (await fetch(`http://127.0.0.1:${port}/api/state`)).json();
    const sub = Object.values(state.sessions["MAIN-PC:s2"].subagents)[0];
    assert.ok(sub.prompt.includes("do it"));
    assert.equal(sub.description, "desc");
    assert.ok(sub.reason);

    await post(port, "PreToolUse", { ...base, tool_name: "Write", tool_use_id: "t3", tool_input: { file_path: "C:/x/proj/big.txt", content: "x".repeat(10000) } });
    await server.flush();
    const evs = await (await fetch(`http://127.0.0.1:${port}/api/events?limit=1`)).json();
    assert.equal(evs[0].tool_input._truncated, true);
    assert.equal(evs[0].tool_input.file_path, "C:/x/proj/big.txt", "a clipped input keeps its file name");
    assert.ok(JSON.stringify(evs[0].tool_input).length <= 4096);
  } finally {
    await close(server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("malformed hook URL returns 400 and server survives", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const server = createServer({ dataDir: dir });
  const port = await listen(server);
  try {
    const r = await fetch(`http://127.0.0.1:${port}/hooks/%`, { method: "POST", body: "{}" });
    assert.equal(r.status, 400);
    assert.equal((await fetch(`http://127.0.0.1:${port}/healthz`)).status, 200);
  } finally {
    await close(server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("stale transition is broadcast over SSE", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const server = createServer({ dataDir: dir, staleEveryMs: 20, staleAfterMs: 50 });
  const port = await listen(server);
  const ac = new AbortController();
  try {
    await post(port, "UserPromptSubmit", { session_id: "s3", cwd: "C:/x/p", prompt: "go" });
    const sse = await fetch(`http://127.0.0.1:${port}/api/stream`, { signal: ac.signal });
    const reader = sse.body.getReader();
    const dec = new TextDecoder();
    let buf = "", found = false;
    const deadline = Date.now() + 3000;
    while (!found && Date.now() < deadline) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value);
      found = /event: state\ndata: .*"status":"stale"/.test(buf);
    }
    assert.ok(found, "expected state message with stale status");
  } finally {
    ac.abort();
    await close(server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("lessons and stats endpoints", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const lessonsFile = path.join(dir, "lessons.md");
  fs.writeFileSync(lessonsFile, ["# Lessons", "", "- 2026-11-01: Never kill node by name.", "- No date here.", "not a bullet", ""].join(String.fromCharCode(10)));
  const server = createServer({ dataDir: path.join(dir, "ev"), lessonsFile });
  const port = await listen(server);
  try {
    const l = await (await fetch(`http://127.0.0.1:${port}/api/lessons`)).json();
    assert.deepEqual(l.lessons, [
      { date: "2026-11-01", text: "Never kill node by name." },
      { date: "", text: "No date here." },
    ]);

    const base = { session_id: "s1", cwd: "C:/x/proj" };
    await post(port, "PreToolUse", { ...base, tool_name: "Bash", tool_input: {}, tool_use_id: "t1" });
    await post(port, "PostToolUse", { ...base, tool_name: "Bash", tool_use_id: "t1" });
    await server.flush();
    const st = await (await fetch(`http://127.0.0.1:${port}/api/stats?minutes=5`)).json();
    assert.equal(st.minutes.length, 5);
    assert.equal(st.to - st.from, 5 * 60000);
    const total = (k) => st.minutes.reduce((a, m) => a + Object.values(m[k]).reduce((x, y) => x + y, 0), 0);
    assert.equal(total("byHost"), 2);
    assert.equal(st.minutes.reduce((a, m) => a + (m.byHost["MAIN-PC"] ?? 0), 0), 2);
    assert.equal(st.minutes.reduce((a, m) => a + (m.byEvent.PreToolUse ?? 0), 0), 1);
  } finally {
    await close(server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("version endpoint reports newest dist mtime", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const distDir = path.join(dir, "dist");
  fs.mkdirSync(distDir);
  fs.writeFileSync(path.join(distDir, "app.js"), "x");
  fs.writeFileSync(path.join(distDir, "app.css"), "y");
  fs.utimesSync(path.join(distDir, "app.css"), new Date(), new Date(Date.now() + 60_000));
  const server = createServer({ dataDir: path.join(dir, "ev"), distDir });
  const port = await listen(server);
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/version`);
    const v = await r.json();
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.equal(v.version, fs.statSync(path.join(distDir, "app.css")).mtimeMs);
    assert.equal(v.builtAt, new Date(v.version).toISOString());
  } finally {
    await close(server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("metrics route passes reducer state, session list and current time and returns the metrics shape", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-metrics-"));
  const sessionsDir = path.join(dir, "sessions");
  fs.mkdirSync(sessionsDir);
  const saved = { id: "chat-1", status: "stopped", model: "claude-opus-5-5", mode: "plan", created: new Date().toISOString() };
  fs.writeFileSync(path.join(sessionsDir, "chat-1.json"), JSON.stringify(saved));
  const metrics = {
    agentsWorking: 1, waitingOnYou: 0, tokensToday: { byModel: { "claude-opus-5-5": 15 }, total: 15 },
    costToday: 0.0123, chatsFinished: 1, chatsFailed: 0, medianFirstReplyMs: 20,
    activity: [{ t: Date.now(), byHost: { "MAIN-PC": 1 } }], changes: [{ text: "Chats finished", value: 1 }],
  };
  let inputs;
  const server = createServer({
    dataDir: path.join(dir, "events"), sessionsDir,
    loadModule: async (specifier) => {
      assert.equal(specifier, "./metrics.mjs");
      return { computeMetrics: (...args) => { inputs = args; return metrics; } };
    },
  });
  const port = await listen(server);
  try {
    await post(port, "SessionStart", { session_id: "s1", cwd: dir, model: "claude-opus-5-5" });
    const state = await (await fetch(`http://127.0.0.1:${port}/api/state`)).json();
    const before = Date.now();
    const response = await fetch(`http://127.0.0.1:${port}/api/metrics`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /application\/json/);
    assert.deepEqual(await response.json(), metrics);
    assert.deepEqual(inputs[0], state);
    assert.deepEqual(inputs[1], server.sessions.list());
    assert.equal(inputs[1][0].id, saved.id);
    assert.ok(inputs[2] >= before && inputs[2] <= Date.now());
    await server.flush();
  } finally {
    await close(server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("pulls route forwards the optional decoded branch and returns the pulls shape", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-pulls-"));
  const branches = [];
  const payload = { pulls: [{
    repo: "joshuahillard/canopy", number: 12, title: "Canopy", state: "OPEN", isDraft: false,
    url: "https://github.com/joshuahillard/canopy/pull/12", branch: "feature/canopy",
    checks: { passed: 3, total: 4 }, additions: 42, deletions: 6, reviewRequested: false, updatedAt: new Date().toISOString(),
  }] };
  const server = createServer({
    dataDir: dir,
    loadModule: async (specifier) => {
      assert.equal(specifier, "./pulls.mjs");
      return { getPulls: async (options) => { branches.push(options); return payload; } };
    },
  });
  const port = await listen(server);
  try {
    for (const query of ["?branch=feature%2Fcanopy", ""]) {
      const response = await fetch(`http://127.0.0.1:${port}/api/pulls${query}`);
      assert.equal(response.status, 200);
      assert.match(response.headers.get("content-type"), /application\/json/);
      assert.deepEqual(await response.json(), payload);
    }
    assert.deepEqual(branches, [{ branch: "feature/canopy" }, { branch: undefined }]);
  } finally {
    await close(server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("dashboard modules return 503 while missing and recover when available", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-dashboard-"));
  let available = false;
  const server = createServer({
    dataDir: dir,
    loadModule: async () => {
      if (!available) throw Object.assign(new Error("missing"), { code: "ERR_MODULE_NOT_FOUND" });
      return { computeMetrics: () => ({ agentsWorking: 0 }), getPulls: async () => ({ pulls: [] }) };
    },
  });
  const port = await listen(server);
  try {
    for (const route of ["metrics", "pulls"]) {
      const response = await fetch(`http://127.0.0.1:${port}/api/${route}`);
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), { error: "dashboard module unavailable" });
    }
    available = true;
    for (const route of ["metrics", "pulls"]) {
      assert.equal((await fetch(`http://127.0.0.1:${port}/api/${route}`)).status, 200);
    }
    assert.equal((await fetch(`http://127.0.0.1:${port}/healthz`)).status, 200);
  } finally {
    await close(server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("security: rebinding hosts, browser hooks, cross-site calls, bad paths and page headers", async () => {
  const http = await import("node:http");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), "aw-dist-"));
  fs.writeFileSync(path.join(dist, "index.html"), "<script>var a=1\r\n</script><script type=module src=/app.js></script>");
  const server = createServer({ dataDir: dir, distDir: dist });
  const port = await listen(server);
  const req = (method, p, headers = {}, body) => new Promise((resolve) => {
    const q = http.request({ host: "127.0.0.1", port, method, path: p, headers }, (r) => { r.resume(); r.on("end", () => resolve(r)); });
    if (body) q.write(body);
    q.end();
  });
  try {
    const evil = { host: `evil.example:${port}`, origin: `http://evil.example:${port}`, "content-type": "application/json" };
    assert.equal((await req("POST", "/api/sessions", evil, JSON.stringify({ cwd: dir, prompt: "x" }))).statusCode, 403);
    assert.equal((await req("GET", "/api/state", { host: `evil.example:${port}` })).statusCode, 403);
    assert.equal((await req("GET", "/api/state", { host: `localhost:${port}` })).statusCode, 200);
    assert.equal((await req("POST", "/hooks/Stop", { origin: "https://evil.example", "content-type": "text/plain" }, "{}")).statusCode, 403);
    assert.equal((await req("POST", "/hooks/Stop", { "sec-fetch-site": "cross-site" }, "{}")).statusCode, 403);
    assert.equal((await req("GET", "/api/events", { "sec-fetch-site": "cross-site", "sec-fetch-mode": "no-cors" })).statusCode, 403);
    assert.equal((await req("GET", "/", { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate" })).statusCode, 200);
    assert.equal((await req("GET", "/%E0%A4%A")).statusCode, 400);
    assert.equal((await req("GET", "/healthz")).statusCode, 200);
    fs.writeFileSync(path.join(dist, "..hidden.js"), "x");
    assert.equal((await req("GET", "/..hidden.js")).statusCode, 200);
    assert.equal((await req("GET", "/..%2fx")).statusCode, 403);
    const page = await req("GET", "/");
    assert.equal(page.headers["x-frame-options"], "DENY");
    const csp = page.headers["content-security-policy"];
    assert.match(csp, /frame-ancestors 'none'/);
    assert.equal(csp.match(/'sha256-/g).length, 1);
    assert.ok(csp.includes(`'sha256-${createHash('sha256').update('var a=1\n').digest('base64')}'`));
  } finally {
    await close(server);
  }
});

test("remote clients must prove a secret; loopback is unchanged", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const secretsDir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-secrets-"));
  createAuth(secretsDir).accessToken();
  const mk = (isLocal) => createServer({ dataDir: dir, secretsDir, isLocal });
  const remote = mk(() => false);
  const local = mk(() => true);
  const rp = await listen(remote);
  const lp = await listen(local);
  const access = fs.readFileSync(path.join(secretsDir, "access-token"), "utf8").trim();
  const hook = fs.readFileSync(path.join(secretsDir, "hook-header"), "utf8").trim().split(": ")[1];
  const hookPost = (port, headers = {}) => fetch(`http://127.0.0.1:${port}/hooks/Stop`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ session_id: "s1", cwd: "C:/x" }) });
  const api = (headers = {}) => fetch(`http://127.0.0.1:${rp}/api/state`, { headers });
  try {
    assert.equal((await hookPost(rp)).status, 401);
    assert.equal((await hookPost(rp, { "x-canopy-hook-token": "wrong" })).status, 401);
    assert.equal((await hookPost(rp, { "x-canopy-hook-token": hook })).status, 200);
    assert.equal((await hookPost(rp, { "x-canopy-token": access })).status, 200);
    assert.equal((await hookPost(rp, { "x-canopy-hook-token": hook, origin: "http://evil" })).status, 403);

    const noCookie = await api();
    assert.equal(noCookie.status, 401);
    assert.match(await noCookie.text(), /node server\/auth\.mjs link/);
    assert.equal((await api({ cookie: `canopy_access=${access}` })).status, 200);
    assert.equal((await api({ "x-canopy-token": access })).status, 200);
    assert.equal((await api({ "x-canopy-hook-token": hook })).status, 401);

    const linked = await fetch(`http://127.0.0.1:${rp}/some/page?a=1&token=${access}`, { redirect: "manual" });
    assert.equal(linked.status, 303);
    assert.equal(linked.headers.get("location"), "/some/page?a=1");
    const cookie = linked.headers.get("set-cookie");
    assert.ok(cookie.startsWith(`canopy_access=${access};`) && cookie.includes("HttpOnly") && cookie.includes("SameSite=Strict") && cookie.includes("Max-Age=31536000"));
    assert.equal((await fetch(`http://127.0.0.1:${rp}/?token=wrong`, { redirect: "manual" })).status, 401);

    const health = await fetch(`http://127.0.0.1:${rp}/healthz`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { ok: true });
    const full = await (await fetch(`http://127.0.0.1:${rp}/healthz`, { headers: { cookie: `canopy_access=${access}` } })).json();
    assert.ok("uptime" in full);

    assert.equal((await fetch(`http://127.0.0.1:${lp}/api/state`)).status, 200);
    assert.equal((await hookPost(lp)).status, 200);
    assert.ok("uptime" in await (await fetch(`http://127.0.0.1:${lp}/healthz`)).json());

    const upgrade = (port, extra = "") => new Promise((resolve) => {
      const s = net.connect(port, "127.0.0.1", () => s.write(`GET /ws/state HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n${extra}\r\n`));
      let buf = "";
      s.on("data", (d) => { buf += d; });
      s.on("close", () => resolve(buf));
    });
    assert.match(await upgrade(rp), /^HTTP\/1\.1 401/);
  } finally {
    await close(remote);
    await close(local);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(secretsDir, { recursive: true, force: true });
  }
});

test("usage facts route passes the range through and rejects bad dates", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-facts-"));
  const calls = [];
  const server = createServer({
    dataDir: dir,
    loadModule: async (specifier) => {
      assert.equal(specifier, "./usage.mjs");
      return { getFacts: (opts) => { calls.push(opts); return { generatedAt: 1, rows: [] }; }, getUsage: async () => ({ days: [] }), sessionProjects: () => ({}), usageVersion: () => 1 };
    },
  });
  const port = await listen(server);
  try {
    const ok = await fetch(`http://127.0.0.1:${port}/api/usage/facts?from=2026-11-01&to=2026-11-02`);
    assert.equal(ok.status, 200);
    assert.ok(ok.headers.get("etag"));
    assert.deepEqual(await ok.json(), { generatedAt: 1, rows: [] });
    const last = calls.at(-1);
    assert.equal(last.from, "2026-11-01");
    assert.equal(last.to, "2026-11-02");
    assert.deepEqual(last.names, { "canopy": "Canopy", "agent-watch": "Canopy" });
    for (const q of ["from=yesterday", "to=2026-13-45", "from=2026-1-1"]) {
      assert.equal((await fetch(`http://127.0.0.1:${port}/api/usage/facts?${q}`)).status, 400, q);
    }
  } finally {
    await close(server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("/api/stats keeps events from the last 24 h held in yesterday's UTC file", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const ts = new Date(Date.now() - 2 * 3_600_000).toISOString();
  const file = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10) + ".jsonl";
  fs.writeFileSync(path.join(dir, file), JSON.stringify({ ts, host: "MAIN-PC", event: "Stop", session_id: "old" }) + "\n");
  const server = createServer({ dataDir: dir });
  const port = await listen(server);
  try {
    const stats = await (await fetch(`http://127.0.0.1:${port}/api/stats?minutes=240`)).json();
    const total = stats.minutes.reduce((n, m) => n + (m.byEvent.Stop ?? 0), 0);
    assert.equal(total, 1);
  } finally {
    await close(server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("long string fields are clipped at ingest and a burst of events folds into one state", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const server = createServer({ dataDir: dir });
  const port = await listen(server);
  try {
    await Promise.all([
      post(port, "UserPromptSubmit", { session_id: "b1", cwd: "C:/x", prompt: "p".repeat(50_000) }),
      ...Array.from({ length: 20 }, (_, i) => post(port, "PreToolUse", { session_id: "b1", cwd: "C:/x", tool_name: "Bash", tool_input: { command: "ls" }, tool_use_id: `t${i}` })),
    ]);
    await server.flush();
    const state = await (await fetch(`http://127.0.0.1:${port}/api/state`)).json();
    assert.equal(state.sessions["MAIN-PC:b1"].tool_count, 20);
    const line = fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((e) => typeof e.prompt === "string");
    assert.equal(line.prompt.length, 8000);
    const evs = await (await fetch(`http://127.0.0.1:${port}/api/events?limit=500`)).json();
    assert.equal(evs.length, 21);
  } finally {
    await close(server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("process handlers log failures and shut chats down before exiting", async () => {
  const { EventEmitter } = await import("node:events");
  const { installProcessHandlers } = await import("./server.mjs");
  const proc = new EventEmitter();
  const logs = [];
  const calls = [];
  const server = { sessions: { shutdown: async () => { calls.push("shutdown"); } } };
  installProcessHandlers(server, { proc, exit: (c) => calls.push(`exit ${c}`), log: (...a) => logs.push(a.join(" ")) });
  proc.emit("uncaughtException", new Error("boom"));
  proc.emit("unhandledRejection", new Error("nope"));
  assert.equal(logs.length, 2);
  assert.deepEqual(calls, []);
  proc.emit("SIGTERM");
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(calls, ["shutdown", "exit 0"]);
});

test("/api/trail serves a worker's full trail while /api/state keeps only the tail", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const server = createServer({ dataDir: dir });
  const port = await listen(server);
  try {
    const base = { session_id: "s1", cwd: "C:/x/proj" };
    const steps = [
      ["SessionStart", { source: "startup", model: "m" }],
      ["SubagentStart", { agent_id: "w1", agent_type: "general" }],
      ...Array.from({ length: 5 }, (_, i) => ["PreToolUse", { agent_id: "w1", tool_name: "Edit", tool_input: { file_path: `C:/x/f${i}.txt` }, tool_use_id: `t${i}` }]),
    ];
    for (const [ev, extra] of steps) assert.equal((await post(port, ev, { ...base, ...extra })).status, 200);
    await server.flush();
    const url = (q) => `http://127.0.0.1:${port}/api/trail?${q}`;
    const state = await (await fetch(`http://127.0.0.1:${port}/api/state`)).json();
    const sub = state.sessions["MAIN-PC:s1"].subagents.w1;
    assert.equal(sub.trail.length, 2);
    assert.equal(sub.trail_summary.edits, 5);
    const one = await (await fetch(url("key=MAIN-PC%3As1&agent_id=w1"))).json();
    assert.ok(one.trails.w1.length > 5);
    assert.deepEqual(Object.keys((await (await fetch(url("key=MAIN-PC%3As1"))).json()).trails), ["w1"]);
    assert.equal((await fetch(url("key=nope"))).status, 404);
    assert.equal((await fetch(url("key=MAIN-PC%3As1&agent_id=zz"))).status, 404);
  } finally {
    await close(server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("B280: /api/trail folds a worker past the 200-entry cap again from the log", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const server = createServer({ dataDir: dir });
  const port = await listen(server);
  try {
    const base = { session_id: "s1", cwd: "C:/x/proj" };
    const steps = [
      ["SessionStart", { source: "startup", model: "m" }],
      ["SubagentStart", { agent_id: "w1", agent_type: "general" }],
      ...Array.from({ length: 250 }, (_, i) => ["PreToolUse", { agent_id: "w1", tool_name: "Read", tool_input: { file_path: `C:/x/f${i}.txt` }, tool_use_id: `t${i}` }]),
    ];
    for (const [ev, extra] of steps) assert.equal((await post(port, ev, { ...base, ...extra })).status, 200);
    await server.flush();
    const { trails } = await (await fetch(`http://127.0.0.1:${port}/api/trail?key=MAIN-PC%3As1&agent_id=w1`)).json();
    assert.ok(trails.w1.length > 250);
    assert.equal(trails.w1.filter((t) => t.kind === "tool")[0].text, "C:/x/f0.txt");
  } finally {
    await close(server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("POST /api/setup/machines adds a host and keeps other machines' ip, ssh and home", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const setup = createSetup({ file: path.join(dir, "canopy.json") });
  setup.put({ machines: [{ name: "A", local: true }, { name: "B", ip: "10.0.0.2", ssh: "me@b", home: "/home/me" }] });
  const server = createServer({ dataDir: dir, setup });
  const port = await listen(server);
  try {
    const url = `http://127.0.0.1:${port}/api/setup/machines`;
    const send = (headers = {}) => fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ name: "laptop", label: "laptop" }) });
    assert.equal((await send({ origin: "http://evil.example" })).status, 403);
    const v = await (await send()).json();
    assert.deepEqual(v.machines.map((m) => m.name), [setup.view().localMachine, "B", "LAPTOP"]);
    assert.deepEqual([v.machines[1].ip, v.machines[1].ssh, v.machines[1].home], ["10.0.0.2", "me@b", "/home/me"]);
  } finally { await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("explorer accepts a known folder whose name has a space and refuses an unknown one", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const known = path.join(dir, "Library Nook");
  const other = path.join(dir, "Other Place");
  fs.mkdirSync(known); fs.mkdirSync(other);
  const server = createServer({ dataDir: path.join(dir, "data") });
  const port = await listen(server);
  try {
    await post(port, "SessionStart", { session_id: "sx", cwd: known, source: "startup", model: "m" }, localName());
    await server.flush();
    const get = (c) => fetch(`http://127.0.0.1:${port}/api/explorer?cwd=${encodeURIComponent(c)}`);
    assert.equal((await get(known)).status, 200);
    assert.equal((await get(other)).status, 404);
  } finally { await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---- bug hunt 2026-11-06 ----

test("New file and New folder in the Files panel create inside a known folder", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const known = path.join(dir, "proj");
  fs.mkdirSync(known);
  const server = createServer({ dataDir: path.join(dir, "data") });
  const port = await listen(server);
  try {
    await post(port, "SessionStart", { session_id: "se", cwd: known, source: "startup", model: "m" }, localName());
    await server.flush();
    const r = await fetch(`http://127.0.0.1:${port}/api/explorer`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cwd: known, path: "new.txt", dir: false }) });
    assert.equal(r.status, 200);
    assert.ok(fs.existsSync(path.join(known, "new.txt")));
  } finally { await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a project folder with no chat yet can list files, and a chat on another machine never lists this one's disk", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const proj = path.join(dir, "proj");
  const shared = path.join(dir, "shared");
  fs.mkdirSync(proj); fs.mkdirSync(shared);
  fs.writeFileSync(path.join(proj, "readme.md"), "hi");
  const projects = { view: () => ({ projects: [{ folder: proj, isLocal: true }, { folder: shared, isLocal: false }] }), route: async () => false };
  const server = createServer({ dataDir: path.join(dir, "data"), projects });
  const port = await listen(server);
  try {
    const files = await fetch(`http://127.0.0.1:${port}/api/files?cwd=${encodeURIComponent(proj)}&q=readme`);
    assert.equal(files.status, 200);
    assert.ok((await files.json()).files.length > 0);
    const r = await fetch(`http://127.0.0.1:${port}/hooks/SessionStart`, { method: "POST", headers: { "content-type": "application/json", "x-agent-host": "OTHER-PC" }, body: JSON.stringify({ session_id: "far", cwd: shared, source: "startup" }) });
    assert.equal(r.status, 200);
    await server.flush();
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/explorer?cwd=${encodeURIComponent(shared)}`)).status, 404);
  } finally { await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a Mac's name.local host is this computer, and unknown API paths are 404 JSON", async () => {
  const http = await import("node:http");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const server = createServer({ dataDir: dir });
  const port = await listen(server);
  const get = (p, host) => new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port, path: p, headers: { host } }, (res) => {
      let body = "";
      res.on("data", (d) => { body += d; });
      res.on("end", () => resolve({ status: res.statusCode, type: res.headers["content-type"], body }));
    }).on("error", reject);
  });
  try {
    assert.equal((await get("/healthz", `${localName().toLowerCase()}.local:${port}`)).status, 200);
    assert.equal((await get("/healthz", `elsewhere.example:${port}`)).status, 403);
    const nope = await get("/api/no-such-route", `localhost:${port}`);
    assert.equal(nope.status, 404);
    assert.match(nope.type, /json/);
  } finally { await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a hook event that cannot be saved is refused and never shown", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const quiet = console.error;
  console.error = () => {};
  const server = createServer({ dataDir: dir });
  const port = await listen(server);
  try {
    fs.mkdirSync(path.join(dir, `${new Date().toISOString().slice(0, 10)}.jsonl`));
    const r = await post(port, "UserPromptSubmit", { session_id: "lost", cwd: "C:/x", prompt: "gone" });
    assert.equal(r.status, 500);
    const state = await (await fetch(`http://127.0.0.1:${port}/api/state`)).json();
    assert.equal(state.sessions["MAIN-PC:lost"], undefined);
  } finally { console.error = quiet; await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a torn last line in today's event file does not swallow the next event", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const file = path.join(dir, `${new Date().toISOString().slice(0, 10)}.jsonl`);
  fs.writeFileSync(file, '{"ts":"2026-01-01T00:00:00.000Z","event":"Stop"');
  const server = createServer({ dataDir: dir });
  const port = await listen(server);
  try {
    assert.equal((await post(port, "UserPromptSubmit", { session_id: "t1", cwd: "C:/x", prompt: "after the crash" })).status, 200);
    await server.flush();
    const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean);
    assert.equal(JSON.parse(lines.at(-1)).prompt, "after the crash");
  } finally { await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("search finds a Codex chat hosted in Canopy under its live key", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const sessionsDir = path.join(dir, "sessions");
  fs.mkdirSync(sessionsDir);
  const now = new Date().toISOString();
  fs.writeFileSync(path.join(sessionsDir, "cx.json"), JSON.stringify({ id: "cx", cwd: dir, model: "gpt-6-luna", mode: "default", title: "Codex work", status: "idle", claudeSessionId: "th", created: now, last: now, archived: false }));
  fs.writeFileSync(path.join(sessionsDir, "cx.jsonl"), [
    { seq: 1, ts: now, type: "user", text: "find the zebrafish bug" },
    { seq: 2, ts: now, type: "assistant_text", text: "The zebrafish bug is in parse." },
  ].map((e) => JSON.stringify(e)).join("\n") + "\n");
  const server = createServer({ dataDir: path.join(dir, "data"), sessionsDir });
  const port = await listen(server);
  try {
    const r = await (await fetch(`http://127.0.0.1:${port}/api/search?q=zebrafish`)).json();
    assert.equal(r.chats.length, 1);
    assert.equal(r.chats[0].key, "live:cx");
    assert.equal(r.chats[0].title, "Codex work");
  } finally { await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---- pre-push review 2026-11-06 ----

test("a chat whose host differs from this machine's name only in case can list its folder", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const proj = path.join(dir, "proj");
  fs.mkdirSync(proj);
  fs.writeFileSync(path.join(proj, "readme.md"), "hi");
  const setup = createSetup({ file: path.join(dir, "canopy.json") });
  setup.put({ machines: [{ name: localName().toUpperCase(), local: true }] });
  const server = createServer({ dataDir: path.join(dir, "data"), setup });
  const port = await listen(server);
  try {
    assert.equal((await post(port, "SessionStart", { session_id: "lc", cwd: proj, source: "startup", model: "m" }, localName().toLowerCase())).status, 200);
    await server.flush();
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/files?cwd=${encodeURIComponent(proj)}&q=readme`)).status, 200);
  } finally { await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("/api/trail reuses a worker's folded trail until that chat has a new event", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const server = createServer({ dataDir: dir });
  const port = await listen(server);
  try {
    const base = { session_id: "s1", cwd: "C:/x/proj" };
    const tool = (i) => ["PreToolUse", { agent_id: "w1", tool_name: "Read", tool_input: { file_path: `C:/x/f${i}.txt` }, tool_use_id: `t${i}` }];
    const steps = [["SessionStart", { source: "startup", model: "m" }], ["SubagentStart", { agent_id: "w1", agent_type: "general" }], ...Array.from({ length: 250 }, (_, i) => tool(i))];
    for (const [ev, extra] of steps) assert.equal((await post(port, ev, { ...base, ...extra })).status, 200);
    await server.flush();
    const trail = async () => (await (await fetch(`http://127.0.0.1:${port}/api/trail?key=MAIN-PC%3As1&agent_id=w1`)).json()).trails.w1;
    const first = await trail();
    // Folding 250 events parses each one's time; a reused fold parses almost none.
    const parse = t.mock.method(Date, "parse");
    const again = await trail();
    assert.ok(parse.mock.callCount() < 50, `parsed ${parse.mock.callCount()} times`);
    assert.deepEqual(again, first);
    parse.mock.restore();
    const [ev, extra] = tool(250);
    assert.equal((await post(port, ev, { ...base, ...extra })).status, 200);
    await server.flush();
    assert.equal((await trail()).filter((x) => x.kind === "tool").at(-1).text, "C:/x/f250.txt");
  } finally { await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("sending to a chat reads its device without loading the transcript", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const sessionsDir = path.join(dir, "sessions");
  fs.mkdirSync(sessionsDir);
  const now = new Date().toISOString();
  fs.writeFileSync(path.join(sessionsDir, "c1.json"), JSON.stringify({ id: "c1", cwd: dir, model: "claude-haiku-5-5", mode: "default", title: "t", status: "stopped", created: now, last: now, archived: false, device: "local" }));
  const server = createServer({ dataDir: path.join(dir, "data"), sessionsDir });
  const port = await listen(server);
  const gets = [];
  const { get } = server.sessions;
  server.sessions.get = (...a) => { gets.push(a); return get(...a); };
  server.sessions.send = () => ({ ok: true });
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/sessions/c1/send`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "hi" }) });
    assert.equal(r.status, 202);
    assert.deepEqual(gets, []);
  } finally { await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("search reads a hosted chat's transcript once while the chat has no new messages", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const sessionsDir = path.join(dir, "sessions");
  fs.mkdirSync(sessionsDir);
  const now = new Date().toISOString();
  fs.writeFileSync(path.join(sessionsDir, "cx.json"), JSON.stringify({ id: "cx", cwd: dir, model: "gpt-6-luna", mode: "default", title: "Codex work", status: "idle", claudeSessionId: "th", created: now, last: now, archived: false }));
  fs.writeFileSync(path.join(sessionsDir, "cx.jsonl"), JSON.stringify({ seq: 1, ts: now, type: "user", text: "find the zebrafish bug" }) + "\n");
  const server = createServer({ dataDir: path.join(dir, "data"), sessionsDir });
  const port = await listen(server);
  let reads = 0;
  const { transcript } = server.sessions;
  server.sessions.transcript = (id) => { reads++; return transcript(id); };
  try {
    const search = async () => (await (await fetch(`http://127.0.0.1:${port}/api/search?q=zebrafish`)).json()).chats.length;
    assert.equal(await search(), 1);
    assert.equal(await search(), 1);
    assert.equal(await search(), 1);
    assert.equal(reads, 1);
  } finally { await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("sessions a Canopy started stay off the chat lists; typed chats stay on", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const season = "Read the season rules first. " + "x".repeat(400);
  fs.writeFileSync(path.join(root, "cloud-agents.json"), JSON.stringify({ agents: [{ id: "desk", name: "Desk" }], runs: [{ id: "r1", agentId: "desk", sessionId: "run", state: "done" }] }));
  fs.writeFileSync(path.join(root, "automations.json"), JSON.stringify({ automations: [{ id: "a1", name: "Season", prompt: season, agent: "desk", enabled: false, triggers: [] }, { id: "a2", name: "Short", prompt: "Review", agent: "desk", enabled: false, triggers: [] }], runs: [] }));
  const server = createServer({ dataDir: path.join(root, "data") });
  const port = await listen(server);
  try {
    for (const [id, prompt] of [["run", "check the board"], ["byhand", `${season}\n\nIf there is nothing worth reporting, reply with exactly NOTHING_TO_REPORT.`], ["mine", "can we fix the sidebar?"], ["review", "Review the sidebar changes"]]) {
      await post(port, "UserPromptSubmit", { session_id: id, cwd: "C:/x/proj", prompt });
    }
    await server.flush();
    const { sessions } = await (await fetch(`http://127.0.0.1:${port}/api/state`)).json();
    assert.equal(sessions["MAIN-PC:run"].headless, true, "a Canopy cloud run");
    assert.equal(sessions["MAIN-PC:byhand"].headless, true, "a season prompt with no run record");
    assert.equal(sessions["MAIN-PC:mine"].headless, false, "a typed chat");
    assert.equal(sessions["MAIN-PC:review"].headless, false, "a typed chat that starts with a short season prompt");
  } finally { await close(server); fs.rmSync(root, { recursive: true, force: true }); }
});


test("run chats are hidden by id: an edited prompt keeps old runs hidden, and after the backfill a typed chat is not", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const edited = "Brand new prompt after the edit";
  const legacy = "Summarize the inbox every morning";
  const auto = (extra) => JSON.stringify({ automations: [{ id: "a1", name: "Season", prompt: edited, agent: "desk", enabled: false, triggers: [] }, { id: "a2", name: "Old", prompt: legacy, agent: "desk", enabled: false, triggers: [] }], runs: [], ...extra });
  const sendAll = async (port, rows) => {
    for (const [id, prompt] of rows) await post(port, "UserPromptSubmit", { session_id: id, cwd: "C:/x/proj", prompt });
  };
  const headless = async (port) => (await (await fetch(`http://127.0.0.1:${port}/api/state`)).json()).sessions;
  fs.writeFileSync(path.join(root, "cloud-agents.json"), JSON.stringify({ agents: [{ id: "desk", name: "Desk" }], runs: [] }));
  fs.writeFileSync(path.join(root, "automations.json"), auto({ backfilled: true, runIds: ["oldrun"] }));
  let server = createServer({ dataDir: path.join(root, "data") });
  let port = await listen(server);
  try {
    await sendAll(port, [["oldrun", "The prompt before the edit"], ["typed", `${edited}\n\nhand typed`], ["mine", "can we fix the sidebar?"]]);
    await server.flush();
    const s = await headless(port);
    assert.equal(s["MAIN-PC:oldrun"].headless, true, "an old run chat stays hidden after its prompt changed");
    assert.equal(s["MAIN-PC:typed"].headless, false, "a hand-typed chat that starts with a season prompt is not hidden after the backfill");
    assert.equal(s["MAIN-PC:mine"].headless, false);
  } finally { await close(server); }
  fs.writeFileSync(path.join(root, "automations.json"), auto({}));
  server = createServer({ dataDir: path.join(root, "data") });
  port = await listen(server);
  try {
    await sendAll(port, [["older", `${legacy}\n\nIf there is nothing worth reporting`]]);
    await server.flush();
    assert.equal((await headless(port))["MAIN-PC:older"].headless, true, "the one-time backfill hides a run from before the ledger");
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, "automations.json"), "utf8")).backfilled, true);
  } finally { await close(server); fs.rmSync(root, { recursive: true, force: true }); }
});

test("the server serves an installed theme pack under /theme/<id>/ and the old themeDir key does nothing", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const setup = createSetup({ file: path.join(dir, "canopy.json") });
  setup.put({ themeDir: path.join(dir, "old") });
  fs.mkdirSync(path.join(dir, "old"));
  fs.writeFileSync(path.join(dir, "old", "theme.css"), "old");
  const packs = path.join(dir, "themes", "packs", "srv-test-theme");
  fs.mkdirSync(packs, { recursive: true });
  fs.writeFileSync(path.join(packs, "theme.css"), ".a{}");
  const server = createServer({ dataDir: dir, setup, themes: createThemes({ dir: path.join(dir, "themes") }) });
  const port = await listen(server);
  try {
    const css = await fetch(`http://127.0.0.1:${port}/theme/srv-test-theme/theme.css`);
    assert.equal(css.status, 200);
    assert.equal(css.headers.get("x-content-type-options"), "nosniff");
    assert.equal(await css.text(), ".a{}");
    assert.equal((await fetch(`http://127.0.0.1:${port}/theme/other/theme.css`)).status, 404);
    assert.notEqual(await (await fetch(`http://127.0.0.1:${port}/theme.css`)).text(), "old");
  } finally { await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a request target the URL parser rejects gets 400, over HTTP and over an upgrade", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-badurl-"));
  const server = createServer({ dataDir: dir });
  const port = await listen(server);
  const raw = (head) => new Promise((resolve) => {
    const s = net.connect(port, "127.0.0.1", () => s.write(head));
    let buf = "";
    s.on("data", (d) => { buf += d; });
    s.on("close", () => resolve(buf));
    s.on("error", () => resolve(buf));
    setTimeout(() => s.destroy(), 1500);
  });
  const ws = "Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n";
  try {
    assert.match(await raw(`GET // HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n\r\n`), /^HTTP\/1\.1 400/);
    assert.match(await raw(`GET // HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n${ws}\r\n`), /^HTTP\/1\.1 400/);
  } finally {
    await close(server);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("session send for a non-local device warms the injected connectors provider", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const sessionsDir = path.join(dir, "sessions");
  fs.mkdirSync(sessionsDir);
  const now = new Date().toISOString();
  fs.writeFileSync(path.join(sessionsDir, "c1.json"), JSON.stringify({ id: "c1", cwd: dir, model: "claude-haiku-5-5", mode: "default", title: "t", status: "stopped", created: now, last: now, archived: false, device: "pc2" }));
  const warmed = [];
  const connectors = () => ({ ready: async (device) => { warmed.push(device); } });
  const server = createServer({ dataDir: path.join(dir, "data"), sessionsDir, connectors });
  const port = await listen(server);
  server.sessions.send = () => ({ ok: true });
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/sessions/c1/send`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "hi" }) });
    assert.equal(r.status, 202);
    assert.deepEqual(warmed, ["pc2"]);
  } finally { await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("a terminal input frame sent in the same write as the upgrade is not lost", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-head-"));
  const written = [];
  const pty = { onData() {}, onExit() {}, write: (d) => written.push(d), resize() {}, kill() {} };
  const server = createServer({ dataDir: dir, spawnPty: async () => pty });
  const port = await listen(server);
  const payload = Buffer.from(JSON.stringify({ t: "i", d: "ls\n" }));
  const frame = Buffer.concat([Buffer.from([0x81, 0x80 | payload.length, 0, 0, 0, 0]), payload]);
  const req = `GET /ws/terminal HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nOrigin: http://127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`;
  const s = net.connect(port, "127.0.0.1", () => s.write(Buffer.concat([Buffer.from(req), frame])));
  try {
    for (let i = 0; i < 40 && !written.length; i++) await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(written, ["ls\n"]);
  } finally { s.destroy(); await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("an event stream is dropped as soon as its backlog passes the bound", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-bp-"));
  const server = createServer({ dataDir: dir, maxStreamBacklog: -1 });
  const port = await listen(server);
  const got = new Promise((r) => server.once("request", (req) => r(req.url)));
  const s = net.connect(port, "127.0.0.1", () => s.write(`GET /api/stream HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n\r\n`));
  s.on("error", () => {});
  const closed = new Promise((r) => s.on("close", r));
  const late = (msg) => new Promise((_, rej) => setTimeout(() => rej(new Error(msg)), 3000).unref());
  try {
    assert.equal(await Promise.race([got, late("request not received")]), "/api/stream");
    await Promise.race([closed, late("stream not dropped")]);
  } finally { s.destroy(); await close(server); fs.rmSync(dir, { recursive: true, force: true }); }
});

test("closing the server stops a running CLI probe", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const server = createServer({ dataDir: dir });
  await listen(server);
  const started = Date.now();
  const probe = runCommand(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { timeout: 60_000 });
  await new Promise((r) => setTimeout(r, 300));
  await close(server);
  const r = await probe;
  assert.notEqual(r.code, 0);
  assert.ok(Date.now() - started < 20_000);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("closing the server clears the daily attachment sweep timer", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const realSet = globalThis.setInterval, realClear = globalThis.clearInterval;
  const daily = new Set(), cleared = new Set();
  globalThis.setInterval = (fn, ms, ...a) => { const h = realSet(fn, ms, ...a); if (ms === 24 * 60 * 60 * 1000) daily.add(h); return h; };
  globalThis.clearInterval = (h) => { cleared.add(h); return realClear(h); };
  try {
    const server = createServer({ dataDir: dir });
    await listen(server);
    await close(server);
    assert.equal(daily.size, 1);
    assert.deepEqual([...daily].filter((h) => !cleared.has(h)), []);
  } finally { globalThis.setInterval = realSet; globalThis.clearInterval = realClear; fs.rmSync(dir, { recursive: true, force: true }); }
});
