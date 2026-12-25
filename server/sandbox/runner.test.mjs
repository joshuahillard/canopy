import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { createRunner, normalizeClaudeLine } from "./runner.mjs";

test("normalizer maps claude stream-json lines", () => {
  const line = JSON.stringify({ type: "assistant", message: { id: "m", content: [{ type: "text", text: "hi" }, { type: "tool_use", id: "t1", name: "Bash", input: { command: "ls" } }] } });
  assert.deepEqual(normalizeClaudeLine(line), [{ kind: "text", text: "hi" }, { kind: "tool", name: "Bash", input: { command: "ls" } }]);
  const big = JSON.stringify({ type: "assistant", message: { id: "m", content: [{ type: "tool_use", id: "t2", name: "Write", input: { file_path: "a.txt", content: "x".repeat(9000), n: 1 } }] } });
  assert.deepEqual(normalizeClaudeLine(big)[0].input, { file_path: "a.txt", content: "x".repeat(500) });
  assert.deepEqual(normalizeClaudeLine(JSON.stringify({ type: "result", subtype: "success", result: "done" })), [{ kind: "result", text: "done" }]);
  assert.deepEqual(normalizeClaudeLine(JSON.stringify({ type: "result", subtype: "error_during_execution", is_error: true, result: "x" })), [{ kind: "result", text: "x", isError: true }]);
  assert.deepEqual(normalizeClaudeLine("not json"), []);
});

async function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "runner-test-"));
  const script = path.join(dir, "fake.mjs");
  fs.writeFileSync(script, `
import readline from "node:readline";
readline.createInterface({ input: process.stdin }).on("line", (l) => {
  const text = JSON.parse(l).message.content[0].text;
  console.log(JSON.stringify({ type: "assistant", message: { id: "m", content: [{ type: "text", text: "echo " + text }] } }));
  console.log(JSON.stringify({ type: "result", subtype: "success", result: "ok" }));
});
`);
  fs.writeFileSync(path.join(dir, "token"), "secret\n");
  const runner = createRunner({ env: {
    CANOPY_AGENT: "claude", CANOPY_AGENT_COMMAND: JSON.stringify([process.execPath, script]),
    CANOPY_RUNNER_TOKEN_FILE: path.join(dir, "token"), CANOPY_WORKSPACE: dir,
  } });
  await new Promise((r) => runner.server.listen(0, "127.0.0.1", r));
  t.after(async () => { await runner.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  return { runner, base: `http://127.0.0.1:${runner.server.address().port}` };
}

const auth = { authorization: "Bearer secret" };

test("auth: healthz open, everything else needs the token", async (t) => {
  const { base } = await setup(t);
  assert.equal((await fetch(`${base}/healthz`)).status, 200);
  assert.equal((await fetch(`${base}/events`)).status, 401);
  assert.equal((await fetch(`${base}/events`, { headers: { authorization: "Bearer nope" } })).status, 401);
  const r = await fetch(`${base}/prompt`, { method: "POST", body: "{}" });
  assert.equal(r.status, 401);
});

async function readEvents(base, after, count) {
  const ctl = new AbortController();
  const res = await fetch(`${base}/events?after=${after}`, { headers: auth, signal: ctl.signal });
  assert.match(res.headers.get("content-type"), /x-ndjson/);
  const out = [];
  let buf = "";
  for await (const chunk of res.body) {
    buf += Buffer.from(chunk).toString();
    let i;
    while ((i = buf.indexOf("\n")) >= 0) { out.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); }
    if (out.length >= count) break;
  }
  ctl.abort();
  return out;
}

test("prompt runs the agent; events stream live and replay after seq", async (t) => {
  const { base } = await setup(t);
  const post = await fetch(`${base}/prompt`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ text: "one" }) });
  assert.equal(post.status, 202);
  const live = await readEvents(base, 0, 5);
  assert.deepEqual(live.map((e) => e.kind), ["user", "status", "text", "result", "status"]);
  assert.equal(live[0].text, "one");
  assert.equal(live[2].text, "echo one");
  assert.deepEqual(live.map((e) => e.seq), [1, 2, 3, 4, 5]);
  const replay = await readEvents(base, 3, 2);
  assert.deepEqual(replay.map((e) => e.seq), [4, 5]);
});

test("multi-byte characters split across /prompt body chunks survive", async (t) => {
  const { base } = await setup(t);
  const u = new URL(base);
  const body = Buffer.from(JSON.stringify({ text: "héllo €" }));
  const cut = body.indexOf(0xc3) + 1;
  await new Promise((resolve, reject) => {
    const r = http.request({ host: u.hostname, port: u.port, path: "/prompt", method: "POST", headers: { ...auth, "content-type": "application/json" } }, (res) => { res.resume(); res.on("end", resolve); });
    r.on("error", reject);
    r.write(body.subarray(0, cut));
    setTimeout(() => r.end(body.subarray(cut)), 30);
  });
  const evs = await readEvents(base, 0, 3);
  assert.equal(evs[0].text, "héllo €");
});

test("an Antigravity runner sends the prompt on stdin and resumes by the reported conversation", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "runner-agy-"));
  const script = path.join(dir, "agy.mjs");
  fs.writeFileSync(script, `
let t = ""; process.stdin.on("data", (d) => { t += d; }); process.stdin.on("end", () => {
  const out = (o) => console.log(JSON.stringify(o));
  out({ event: "init", conversation_id: "conv-1", init: {} });
  out({ event: "step_update", step_update: { step_index: 1, state: "DONE", step_type: "agent_response", text_delta: JSON.stringify(process.argv.slice(2)) + " " + t } });
  out({ event: "result", result: { conversation_id: "conv-1", status: "SUCCESS", response: "ok" } });
});
`);
  fs.writeFileSync(path.join(dir, "token"), "secret\n");
  const runner = createRunner({ env: {
    CANOPY_AGENT: "antigravity", CANOPY_MODEL: "gemini-4-neon-low", CANOPY_AGENT_COMMAND: JSON.stringify([process.execPath, script]),
    CANOPY_RUNNER_TOKEN_FILE: path.join(dir, "token"), CANOPY_WORKSPACE: dir,
  } });
  await new Promise((r) => runner.server.listen(0, "127.0.0.1", r));
  t.after(async () => { await runner.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });
  const base = `http://127.0.0.1:${runner.server.address().port}`;
  const post = (text) => fetch(`${base}/prompt`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify({ text }) });
  assert.equal((await post("first")).status, 202);
  const first = await readEvents(base, 0, 6);
  assert.ok(first.some((e) => e.kind === "text" && e.text.endsWith(" first")));
  assert.ok(first.some((e) => e.kind === "text" && e.text.includes("--dangerously-skip-permissions")));
  await post("second");
  const second = await readEvents(base, first.at(-1).seq, 6);
  assert.ok(second.some((e) => e.kind === "text" && e.text.includes('"--conversation","conv-1"')));
});
