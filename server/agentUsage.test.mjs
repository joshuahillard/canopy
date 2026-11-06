import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { addLine, createAgentUsage, newTranscript, readTranscript, withTranscript } from "./agentUsage.mjs";
import { createServer } from "./server.mjs";
import { emptyState, reduce } from "../shared/reduce.mjs";

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "agent-usage");
const SCRATCH = path.join(os.tmpdir(), "canopy-night", `agent-usage-${process.pid}`);
const SID = "11111111-2222-3333-4444-555555555555";
const FILE = (root) => path.join(root, "C--proj", SID, "subagents", "agent-a1.jsonl");
const TOTAL = { input: 5, output: 50, cacheRead: 200, cacheWrite: 20, cacheWrite1h: 100 };

function scratch(name) {
  const dir = path.join(SCRATCH, name);
  fs.cpSync(FIXTURES, dir, { recursive: true });
  return dir;
}

function stateWith(...agents) {
  let s = emptyState();
  for (const agent_id of agents) {
    s = reduce(s, { ts: "2026-11-01T10:00:00.000Z", host: "MAIN-PC", event: "SubagentStart", session_id: SID, agent_id, agent_type: "foreman-worker" });
  }
  return s;
}

after(() => fs.rmSync(SCRATCH, { recursive: true, force: true }));

test("parser sums each message once, skips synthetic replies and waits on a torn line", async () => {
  const t = newTranscript();
  assert.equal(await readTranscript(FILE(FIXTURES), t), true);
  assert.equal(t.model, "claude-sonnet-5-5");
  assert.deepEqual(t.tokens, TOTAL);
  assert.deepEqual(t.byModel, { "claude-sonnet-5-5": TOTAL });
  assert.deepEqual([...t.seen], ["msg_1", "msg_2"]);
  assert.equal(await readTranscript(FILE(FIXTURES), t), false, "unchanged file is not read again");
});

test("appended lines resume from the offset, finishing the torn line", async () => {
  const root = scratch("append");
  const t = newTranscript();
  await readTranscript(FILE(root), t);
  fs.appendFileSync(FILE(root), ',"output_tokens":7}},"timestamp":"2026-11-01T10:00:05.000Z"}\n'
    + '{"type":"assistant","message":{"model":"claude-opus-5-5","id":"msg_4","content":[],"usage":{"input_tokens":1,"output_tokens":1}}}\n');
  await readTranscript(FILE(root), t);
  assert.equal(t.model, "claude-opus-5-5");
  assert.equal(t.tokens.input, 1006);
  assert.equal(t.tokens.output, 58);
  assert.deepEqual(t.byModel["claude-opus-5-5"], { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 });
});

test("matches subagents to transcripts by agent id and leaves unmatched ones empty", async () => {
  const usage = createAgentUsage({ root: FIXTURES });
  const state = stateWith("a1", "a2");
  assert.equal(usage.apply(state), state, "nothing applies before a refresh");
  assert.equal(await usage.refresh(state), true);
  const out = usage.apply(state);
  const [a1, a2] = ["a1", "a2"].map((id) => out.sessions[`MAIN-PC:${SID}`].subagents[id]);
  assert.equal(a1.model, "claude-sonnet-5-5");
  assert.deepEqual(a1.tokens, TOTAL);
  assert.deepEqual(a1.usageMessageIds, ["msg_1", "msg_2"]);
  assert.equal(a2.model, null);
  assert.deepEqual(a2.tokens, state.sessions[`MAIN-PC:${SID}`].subagents.a2.tokens);
  assert.equal(state.sessions[`MAIN-PC:${SID}`].subagents.a1.model, null, "the reducer state is not changed");
  assert.equal(await usage.refresh(state), false, "an unchanged transcript is not reported again");

  // A tailer event for a message already in the snapshot is not counted twice.
  const next = reduce(out, { ts: "2026-11-01T10:00:06.000Z", host: "MAIN-PC", event: "AssistantText", session_id: SID, agent_id: "a1", message_id: "msg_2", model: "claude-sonnet-5-5", usage: { input_tokens: 3, output_tokens: 40 } });
  assert.deepEqual(next.sessions[`MAIN-PC:${SID}`].subagents.a1.tokens, TOTAL);
});

test("/api/state serves transcript usage for subagents", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-"));
  const server = createServer({ dataDir: dir, agentUsage: createAgentUsage({ root: FIXTURES }) });
  const port = await new Promise((r) => server.listen(0, "127.0.0.1", () => r(server.address().port)));
  try {
    await fetch(`http://127.0.0.1:${port}/hooks/SubagentStart`, {
      method: "POST", headers: { "content-type": "application/json", "x-agent-host": "MAIN-PC" },
      body: JSON.stringify({ session_id: SID, agent_id: "a1", agent_type: "foreman-worker" }),
    });
    await server.flush();
    await new Promise((r) => setTimeout(r, 50));
    await server.scanAgentUsage();
    const state = await (await fetch(`http://127.0.0.1:${port}/api/state`)).json();
    const a1 = state.sessions[`MAIN-PC:${SID}`].subagents.a1;
    assert.equal(a1.model, "claude-sonnet-5-5");
    assert.deepEqual(a1.tokens, TOTAL);
  } finally {
    server.closeClients();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("an agent id with path characters is never read, and engine wrappers keep their own model", async () => {
  const usage = createAgentUsage({ root: FIXTURES });
  let state = stateWith("../a1");
  assert.equal(await usage.refresh(state), false);
  state = reduce(emptyState(), { ts: "2026-11-01T10:00:00.000Z", host: "MAIN-PC", event: "SubagentStart", session_id: SID, agent_id: "a1", agent_type: "codex" });
  await usage.refresh(state);
  assert.equal(usage.apply(state), state, "a codex wrapper never takes the wrapper transcript's Claude model");
});

test("a codex wrapper takes the model from the first codex exec header in a tool result", () => {
  const t = newTranscript();
  const result = (text) => Buffer.from(JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content: text }] } }));
  addLine(t, Buffer.from(JSON.stringify({ type: "user", message: { content: "Run codex\nworkdir: C:/z\nmodel: gpt-6-luna\nprovider: openai" } })));
  assert.equal(t.engineModel, null, "a prompt that quotes a header never counts");
  addLine(t, result("OpenAI Codex\n--------\nworkdir: C:/x\nmodel: gpt-6-astra\nprovider: openai\napproval: never"));
  addLine(t, result("workdir: C:/y\nmodel: gpt-6-luna\nprovider: openai"));
  assert.equal(t.engineModel, "gpt-6-astra", "a later quoted header cannot relabel the worker");
  assert.equal(t.model, null, "the header never becomes the wrapper's Claude model");
  const sub = { agent_id: "a1", agent_type: "codex", model: null };
  assert.equal(withTranscript(sub, t).engine_model, "gpt-6-astra");
  for (const agent_type of ["cursor", "foreman-light"]) {
    const other = { ...sub, agent_type };
    assert.equal(withTranscript(other, t).engine_model, undefined, `${agent_type} never gets engine_model`);
  }
});

test("a cursor wrapper takes the model from its own first cursor-agent call", () => {
  const t = newTranscript();
  const call = (command) => Buffer.from(JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Bash", input: { command } }] } }));
  addLine(t, Buffer.from(JSON.stringify({ type: "user", message: { content: 'Run -File "$LOCALAPPDATA/cursor-agent/agent.ps1" --model "grok-4.7-xhigh"' } })));
  addLine(t, call('powershell -File "$LOCALAPPDATA/cursor-agent/agent.ps1" -p --model "<model id>"'));
  addLine(t, call(`echo 'MSYSTEM= powershell -File "$LOCALAPPDATA/cursor-agent/agent.ps1" --model "grok-4.7-xhigh"'\n# powershell -File cursor-agent/agent.ps1 --model "grok-4.7-high"`));
  assert.equal(t.cursorModel, null, "prompts, the placeholder, echoes and comments never count");
  addLine(t, call('task="$(cat x)"\nMSYSTEM= SHELL= powershell -File "$LOCALAPPDATA/cursor-agent/agent.ps1" -p --trust --model "composer-2.5-fast" --output-format text "$task"'));
  addLine(t, call('powershell -File "$LOCALAPPDATA/cursor-agent/agent.ps1" --model "grok-4.7-high"'));
  assert.equal(t.cursorModel, "composer-2.5-fast", "a retry with another model cannot relabel the worker");
  const same = newTranscript();
  addLine(same, call('task="$(cat x)"; MSYSTEM= SHELL= powershell -NoProfile -File "$LOCALAPPDATA/cursor-agent/agent.ps1" -p --model "grok-4.7-high" --mode=ask'));
  assert.equal(same.cursorModel, "grok-4.7-high", "a call after a semicolon on the same line counts");
  const edge = newTranscript();
  addLine(edge, call(`echo 'x; powershell -File "$LOCALAPPDATA/cursor-agent/agent.ps1" --model "grok-4.7-xhigh"'`));
  assert.equal(edge.cursorModel, null, "a single-quoted call after ; is text, not a call");
  addLine(edge, call('task="$(cat x)" MSYSTEM= SHELL= pwsh -File "C:/Users/Jane Doe/cursor-agent/agent.ps1" --model "composer-2.5-fast"'));
  assert.equal(edge.cursorModel, "composer-2.5-fast", "quoted assignment values and a path with spaces still count");
  const sub = { agent_id: "a1", agent_type: "cursor", model: null };
  assert.equal(withTranscript(sub, t).engine_model, "composer-2.5-fast");
  assert.equal(withTranscript({ ...sub, agent_type: "codex" }, t).engine_model, undefined, "a codex wrapper never takes a cursor model");
});

test("codex and cursor wrappers carry the token total their engine printed, each result once", () => {
  const result = (text, id) => Buffer.from(JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: text }] } }));
  const codex = newTranscript();
  addLine(codex, Buffer.from(JSON.stringify({ type: "user", message: { content: "workdir: C:/z\nmodel: gpt-6-luna\nprovider: openai\ntokens used\n9,999" } })));
  addLine(codex, result("tokens used\n5,000", "t0"));
  assert.equal(codex.codexTokens, 0, "a prompt, or a total before any codex header, never counts");
  addLine(codex, result("workdir: C:/x\nmodel: gpt-6-astra\nprovider: openai\n--------\nuser\nhi", "t1"));
  addLine(codex, result("...\ntokens used\n102,499\nDone.", "t2"));
  addLine(codex, result("...\ntokens used\n102,499\nDone.", "t3"));
  addLine(codex, result("...\ntokens used\n102,499\nDone.", "t2"));
  addLine(codex, result("grep 'tokens used' out.txt\n1813:tokens used\n1,000", "t4"));
  assert.equal(codex.codexTokens, 102_499, "the end of one run read twice counts once; numbered grep lines never count");
  addLine(codex, result("second run\ntokens used\n1,000", "t5"));
  assert.equal(codex.codexTokens, 103_499, "a second run adds");
  assert.equal(withTranscript({ agent_id: "a1", agent_type: "codex", model: null }, codex).engine_tokens, 103_499);
  assert.equal(withTranscript({ agent_id: "a1", agent_type: "cursor", model: null }, codex).engine_tokens, undefined);

  const cursor = newTranscript();
  addLine(cursor, result('warn: x\n{"type":"result","subtype":"success","result":"ok","usage":{"inputTokens":8462,"outputTokens":42,"cacheReadTokens":4000,"cacheWriteTokens":10}}', "c1"));
  addLine(cursor, result("plain text answer with inputTokens mentioned", "c2"));
  assert.equal(cursor.cursorTokens, 8514, "cache reads are left out, as in every other token count");
  assert.equal(withTranscript({ agent_id: "a2", agent_type: "cursor", model: null }, cursor).engine_tokens, 8514);
});

test("a Mac or Linux cursor-agent call names the Cursor model", () => {
  const call = (command) => Buffer.from(JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Bash", input: { command } }] } }));
  for (const command of ['cursor-agent -p --trust --model "composer-2.5" "task"', 'cd /w && /usr/local/bin/cursor-agent -p --model grok-4.7-high "task"']) {
    const t = newTranscript();
    addLine(t, call(command));
    assert.ok(["composer-2.5", "grok-4.7-high"].includes(t.cursorModel), command);
  }
  const echo = newTranscript();
  addLine(echo, call('echo cursor-agent --model "composer-2.5"'));
  assert.equal(echo.cursorModel, null, "a command that only mentions cursor-agent is not a call");
});

test("two codex runs that used the same tokens both count, and one run read twice counts once", () => {
  const result = (text, id) => Buffer.from(JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: text }] } }));
  const run = (sid) => `workdir: C:/x\nmodel: gpt-6-luna\nprovider: openai\nsession id: ${sid}\n--------\nuser\nhi\ntokens used\n1,000`;
  const t = newTranscript();
  addLine(t, result(run("019a-aaaa"), "r1"));
  addLine(t, result(run("019a-aaaa"), "r2"));
  assert.equal(t.codexTokens, 1000, "the same run read again counts once");
  addLine(t, result(run("019a-bbbb"), "r3"));
  assert.equal(t.codexTokens, 2000);
});

test("a codex run whose header, session id and total arrive in separate results counts once when reread", () => {
  const result = (text, id) => Buffer.from(JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: text }] } }));
  const header = "workdir: C:/x\nmodel: gpt-6-luna\nprovider: openai";
  const t = newTranscript();
  addLine(t, result(header, "r1"));
  addLine(t, result("session id: 019a-aaaa\n--------\nuser\nhi", "r2"));
  addLine(t, result("tokens used\n1,000", "r3"));
  addLine(t, result(header, "r4"));
  addLine(t, result("tokens used\n1,000", "r5"));
  assert.equal(t.codexTokens, 1000);
  addLine(t, result(header, "r6"));
  addLine(t, result("session id: 019a-bbbb", "r7"));
  addLine(t, result("tokens used\n1,000", "r8"));
  assert.equal(t.codexTokens, 2000, "a second run with its own id counts");
});
