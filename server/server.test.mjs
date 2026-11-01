import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createServer } from "./server.mjs";

const listen = (s) => new Promise((r) => s.listen(0, "127.0.0.1", () => r(s.address().port)));
const close = (s) => { s.closeClients(); s.closeAllConnections(); return new Promise((r) => s.close(r)); };
const post = (port, ev, body) =>
  fetch(`http://127.0.0.1:${port}/hooks/${ev}`, { method: "POST", headers: { "content-type": "application/json", "x-agent-host": "MAIN-PC" }, body: JSON.stringify(body) });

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
    assert.ok(state.sessions["MAIN-PC:s2"].current_tool.summary.startsWith("echo hello"));

    const prompt = "Reason: bounded fix\ndo it";
    await post(port, "PreToolUse", { ...base, tool_name: "Agent", tool_use_id: "t2", tool_input: { prompt, description: "desc", subagent_type: "general" } });
    await post(port, "SubagentStart", { ...base, agent_id: "a1", agent_type: "general" });
    await server.flush();
    state = await (await fetch(`http://127.0.0.1:${port}/api/state`)).json();
    const sub = Object.values(state.sessions["MAIN-PC:s2"].subagents)[0];
    assert.ok(sub.prompt.includes("do it"));
    assert.equal(sub.description, "desc");
    assert.ok(sub.reason);

    await post(port, "PreToolUse", { ...base, tool_name: "Write", tool_use_id: "t3", tool_input: { content: "x".repeat(10000) } });
    await server.flush();
    const evs = await (await fetch(`http://127.0.0.1:${port}/api/events?limit=1`)).json();
    assert.equal(evs[0].tool_input._truncated, true);
    assert.ok(evs[0].tool_input.text.length <= 4096);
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
