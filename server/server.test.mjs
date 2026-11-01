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
