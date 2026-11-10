import fs from "node:fs";
import crypto from "node:crypto";
import readline from "node:readline";

const argv = process.argv.slice(2);
if (process.env.FAKE_CLAUDE_ARGV_FILE) {
  fs.writeFileSync(process.env.FAKE_CLAUDE_ARGV_FILE, JSON.stringify(argv));
  fs.appendFileSync(process.env.FAKE_CLAUDE_ARGV_FILE + ".jsonl", JSON.stringify(argv) + "\n");
}
const after = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : null);
const sessionId = process.env.FAKE_CLAUDE_OMIT_SESSION_ID === "1" ? undefined : after("--resume") ?? `fake-${crypto.randomUUID()}`;
const model = after("--model") ?? "fake-model";
const eofExitCode = Number(process.env.FAKE_CLAUDE_EOF_EXIT_CODE || 0);
const lingerOnEof = process.env.FAKE_CLAUDE_LINGER_ON_EOF === "1";

const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let inited = false;
let n = 0;
let turn = null;
let running = false;
let ended = false;
const queue = [];
const waiters = new Map();

const waitResponse = (requestId, t) =>
  new Promise((resolve) => {
    waiters.set(requestId, resolve);
    t.cancel = () => resolve(null);
  });

async function runTurn(text) {
  const t = { aborted: false, cancel: null };
  turn = t;
  if (!inited) {
    inited = true;
    out({ type: "system", subtype: "init", session_id: sessionId, model });
  }
  n += 1;
  const id = `msg_${n}`;
  out({ type: "stream_event", event: { type: "message_start", message: { id } } });
  out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: "Echo: " } } });
  out({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text } } });
  out({ type: "assistant", message: { id, content: [{ type: "text", text: "Echo: " + text }] }, parent_tool_use_id: null, session_id: sessionId });
  if (text.includes("tool")) {
    const toolId = `toolu_${n}`;
    // "question" asks the user to pick, through the same permission channel Claude Code uses for AskUserQuestion.
    const ask = text.includes("question");
    const name = ask ? "AskUserQuestion" : "Bash";
    const input = ask ? { questions: [{ question: "Which one?", header: "Pick", multiSelect: false, options: [{ label: "Blue" }, { label: "Red" }] }] } : { command: "echo hi" };
    out({ type: "assistant", message: { id, content: [{ type: "tool_use", id: toolId, name, input }] }, parent_tool_use_id: null, session_id: sessionId });
    const requestId = `perm-${n}`;
    out({ type: "control_request", request_id: requestId, request: { subtype: "can_use_tool", tool_name: name, input, tool_use_id: toolId } });
    const res = await waitResponse(requestId, t);
    if (t.aborted || !res) return;
    const allowed = res.response?.response?.behavior === "allow";
    const answers = res.response?.response?.updatedInput?.answers;
    const content = allowed ? (answers ? JSON.stringify(answers) : "hi") : res.response?.response?.message ?? "denied";
    out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: toolId, content, is_error: !allowed }] } });
  }
  if (text.includes("slow")) {
    await sleep(300);
    if (t.aborted) return;
  }
  out({ type: "result", subtype: "success", is_error: false, result: "done", ...(text.includes("explicit model") ? { model: "fake-reported-model" } : {}), total_cost_usd: 0.0123, usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 3, cache_creation_input_tokens: 2 }, duration_ms: 5, num_turns: 1, session_id: sessionId });
}

async function pump() {
  if (running) return;
  running = true;
  while (queue.length) {
    await runTurn(queue.shift());
    turn = null;
  }
  running = false;
  if (ended && !lingerOnEof) process.exit(eofExitCode);
}

function handle(rec) {
  if (rec.type === "control_request") {
    const sub = rec.request?.subtype;
    if (sub === "interrupt" && turn) {
      turn.aborted = true;
      turn.cancel?.();
      out({ type: "result", subtype: "error_during_execution", is_error: true, session_id: sessionId });
    }
    out({ type: "control_response", response: { subtype: "success", request_id: rec.request_id, response: {} } });
  } else if (rec.type === "control_response") {
    const w = waiters.get(rec.response?.request_id);
    if (w) {
      waiters.delete(rec.response.request_id);
      w(rec);
    }
  } else if (rec.type === "user") {
    queue.push(rec.message?.content?.[0]?.text ?? "");
    pump();
  }
}

const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  let rec;
  try { rec = JSON.parse(line); } catch { return; }
  handle(rec);
});
rl.on("close", () => {
  ended = true;
  if (lingerOnEof) setInterval(() => {}, 1000);
  else if (!running) process.exit(eofExitCode);
});
