import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { emptyState, reduce, reduceAll, markStale } from "./reduce.mjs";
import { costOf } from "../web/src/prices.ts";

const load = (name) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
const run = (events, state = emptyState()) => events.reduce(reduce, state);

test("main-pc fixture reduces to the expected session", () => {
  const st = run(load("main-pc-session.jsonl"));
  const ses = st.sessions["MAIN-PC:s-main-1"];
  assert.equal(ses.project, "canopy");
  assert.equal(ses.model, "claude-opus-4-1");
  assert.equal(ses.source, "startup");
  assert.equal(ses.status, "ended");
  assert.equal(ses.tool_count, 4);
  assert.equal(ses.current_tool, null);
  assert.match(ses.ask, /^Find where the hook installer/);
  assert.match(ses.last_message, /^Added the --dry-run flag/);
  assert.equal(ses.trail.at(-1).kind, "end");
  assert.equal(ses.trail.at(-1).text, "prompt_input_exit");
  assert.ok(ses.trail.some((t) => t.kind === "dispatch"));
  assert.deepEqual(ses.pending_dispatches, []);

  const sub = ses.subagents["agent-a1"];
  assert.equal(sub.agent_type, "foreman-light");
  assert.equal(sub.status, "done");
  assert.equal(sub.description, "Find config path");
  assert.equal(sub.reason, "lookup is cheap, send it to foreman-light");
  assert.match(sub.prompt, /^Reason: lookup is cheap/);
  assert.equal(sub.tool_count, 1);
  assert.equal(sub.ended, "2026-11-01T14:00:22.000Z");
  assert.match(sub.last_message, /settings\.json/);
  assert.equal(sub.trail[0].kind, "start");
  assert.equal(sub.trail.at(-1).kind, "end");
});

test("summary per tool type", () => {
  const st = run(load("main-pc-session.jsonl").slice(0, 4));
  assert.equal(st.sessions["MAIN-PC:s-main-1"].current_tool.summary, "Show working tree status");
  assert.equal(st.sessions["MAIN-PC:s-main-1"].current_tool.command, "git status --short");
  assert.equal(st.sessions["MAIN-PC:s-main-1"].status, "working");
  const multi = run([{ host: "H", session_id: "m", ts: "2026-11-01T10:00:00.000Z", event: "PreToolUse", tool_name: "MultiEdit", tool_input: { file_path: "C:/x/a.ts", edits: [] } }]);
  assert.equal(multi.sessions["H:m"].current_tool.summary, "C:/x/a.ts");
});

test("subagent events before SubagentStart create the subagent", () => {
  const st = run(load("stream-pc-session.jsonl"));
  const ses = st.sessions["STREAM-PC:s-stream-1"];
  const sub = ses.subagents["agent-b9"];
  assert.equal(ses.status, "idle");
  assert.equal(sub.agent_type, "foreman-heavy");
  assert.equal(sub.status, "done");
  assert.equal(sub.tool_count, 1);
  assert.equal(sub.reason, null);
  assert.match(sub.prompt, /^Run pytest/);
  assert.equal(ses.tool_count, 1);
});

test("reason parsing is case-insensitive and only reads the first line", () => {
  const dispatch = (prompt) => ({
    ts: "2026-11-01T10:00:00.000Z", host: "H", event: "PreToolUse", session_id: "x",
    tool_name: "Agent", tool_input: { description: "d", subagent_type: "t", prompt },
  });
  const a = run([dispatch("reason: because\nbody")]).sessions["H:x"];
  assert.equal(a.pending_dispatches[0].reason, "because");
  const b = run([dispatch("Do it.\nReason: late")]).sessions["H:x"];
  assert.equal(b.pending_dispatches[0].reason, null);
});

test("SubagentStart picks the pending dispatch with the matching agent_type", () => {
  const base = { host: "H", session_id: "x" };
  const st = run([
    { ...base, ts: "2026-11-01T10:00:00.000Z", event: "PreToolUse", tool_name: "Agent",
      tool_input: { description: "one", subagent_type: "a", prompt: "Reason: r1" } },
    { ...base, ts: "2026-11-01T10:00:01.000Z", event: "PreToolUse", tool_name: "Agent",
      tool_input: { description: "two", subagent_type: "b", prompt: "Reason: r2" } },
    { ...base, ts: "2026-11-01T10:00:02.000Z", event: "SubagentStart", agent_id: "g", agent_type: "b" },
  ]);
  const ses = st.sessions["H:x"];
  assert.equal(ses.subagents.g.reason, "r2");
  assert.equal(ses.subagents.g.description, "two");
  assert.equal(ses.pending_dispatches.length, 1);
  assert.equal(ses.pending_dispatches[0].agent_type, "a");
});

test("markStale flips only working sessions older than 30 minutes", () => {
  let st = run(load("main-pc-session.jsonl").slice(0, 3));
  assert.equal(markStale(st, "2026-11-01T14:20:00.000Z"), st);
  const stale = markStale(st, "2026-11-01T14:31:00.000Z");
  assert.notEqual(stale, st);
  assert.equal(stale.sessions["MAIN-PC:s-main-1"].status, "stale");
  assert.equal(st.sessions["MAIN-PC:s-main-1"].status, "working");
  const idle = run(load("stream-pc-session.jsonl"));
  assert.equal(markStale(idle, "2026-11-02T00:00:00.000Z").sessions["STREAM-PC:s-stream-1"].status, "idle");
  const woken = reduce(stale, { host: "MAIN-PC", session_id: "s-main-1", ts: "2026-11-01T14:40:00.000Z", event: "PostToolUse", tool_name: "Bash" });
  assert.notEqual(woken.sessions["MAIN-PC:s-main-1"].status, "stale");
});

test("stale requires thirty quiet minutes across the parent and all subagents", () => {
  const base = { host: 'H', session_id: 'crew' };
  const st = run([
    { ...base, ts: '2026-11-01T10:00:00.000Z', event: 'UserPromptSubmit', prompt: 'Build it' },
    { ...base, ts: '2026-11-01T10:35:00.000Z', event: 'AssistantText', agent_id: 'nested', text: 'Still building' },
    // Transcript replay arrives after the current activity.
    { ...base, ts: '2026-11-01T10:01:00.000Z', event: 'AssistantText', text: 'Starting the build' },
  ]);
  assert.equal(st.sessions['H:crew'].last_seen, '2026-11-01T10:35:00.000Z');
  assert.equal(st.sessions['H:crew'].subagents.nested.last_seen, '2026-11-01T10:35:00.000Z');
  // Existing snapshots may carry the old parent-only timestamp.
  st.sessions['H:crew'].last_seen = '2026-11-01T10:01:00.000Z';
  assert.equal(markStale(st, '2026-11-01T11:05:00.000Z'), st);
  assert.equal(markStale(st, '2026-11-01T11:05:00.001Z').sessions['H:crew'].status, 'stale');
});

test("a stop event cannot dismiss an idle-prompt notification", () => {
  const base = { host: 'H', session_id: 'input' };
  const st = run([
    { ...base, ts: '2026-11-01T10:00:00.000Z', event: 'Notification', notification_type: 'idle_prompt', message: 'Claude is waiting for your input' },
    { ...base, ts: '2026-11-01T10:00:01.000Z', event: 'Stop', last_assistant_message: 'What is your verdict?' },
  ]);
  assert.equal(st.sessions['H:input'].status, 'waiting');
  assert.equal(st.sessions['H:input'].waiting_reason, 'Claude is waiting for your input');
  const ended = reduce(st, { ...base, ts: '2026-11-01T10:00:02.000Z', event: 'SessionEnd' });
  assert.equal(ended.sessions['H:input'].status, 'ended');
  assert.equal(ended.sessions['H:input'].waiting_reason, null);
});

test("replayed and equal-time events cannot change the latest session status", () => {
  const base = { host: 'H', session_id: 'replay' };
  const stopped = run([
    { ...base, ts: '2026-11-01T10:00:00.000Z', event: 'UserPromptSubmit', prompt: 'Build it' },
    { ...base, ts: '2026-11-01T10:02:00.000Z', event: 'Stop' },
  ]);
  for (const event of ['SessionStart', 'UserPromptSubmit', 'PreToolUse', 'Notification', 'SessionEnd']) {
    for (const ts of ['2026-11-01T10:01:00.000Z', '2026-11-01T10:02:00.000Z']) {
      // Nothing follows a SessionEnd, so one stamped with the Stop is the real end of the chat.
      if (event === 'SessionEnd' && ts === '2026-11-01T10:02:00.000Z') continue;
      const next = reduce(stopped, { ...base, ts, event, prompt: 'Replayed ask', message: 'Replayed wait' });
      assert.equal(next.sessions['H:replay'].status, 'idle', `${event} at ${ts}`);
      assert.equal(next.sessions['H:replay'].last_seen, '2026-11-01T10:02:00.000Z');
      assert.equal(next.sessions['H:replay'].waiting_reason, null);
    }
  }
  const resumed = reduce(stopped, { ...base, ts: '2026-11-01T10:03:00.000Z', event: 'UserPromptSubmit' });
  assert.equal(resumed.sessions['H:replay'].status, 'working');
});

test("a Stop in the same millisecond as its prompt ends the turn", () => {
  const base = { host: 'H', session_id: 'tie', ts: '2026-11-01T10:00:00.000Z' };
  const st = run([{ ...base, event: 'UserPromptSubmit', prompt: 'Fix it' }, { ...base, event: 'Stop' }]);
  assert.equal(st.sessions['H:tie'].status, 'idle');
  const ended = run([{ ...base, event: 'SessionEnd' }, { ...base, event: 'Stop' }]);
  assert.equal(ended.sessions['H:tie'].status, 'ended');
});

test("replayed text retains stale status while still adding history and usage", () => {
  const base = { host: 'H', session_id: 'stale-replay' };
  const active = run([{ ...base, ts: '2026-11-01T10:00:00.000Z', event: 'UserPromptSubmit' }]);
  const stale = markStale(active, '2026-11-01T10:31:00.000Z');
  const next = reduce(stale, {
    ...base, ts: '2026-11-01T09:59:00.000Z', event: 'AssistantText', text: 'Earlier reply', usage: { output_tokens: 12 },
  });
  assert.equal(next.sessions['H:stale-replay'].status, 'stale');
  assert.equal(next.sessions['H:stale-replay'].trail.at(-1).text, 'Earlier reply');
  assert.equal(next.sessions['H:stale-replay'].tokens.output, 12);
});

test("subagent status uses its own newest event time", () => {
  const base = { host: 'H', session_id: 'sub-replay', agent_id: 'child' };
  const stopped = run([
    { ...base, ts: '2026-11-01T10:00:00.000Z', event: 'SubagentStart' },
    { ...base, ts: '2026-11-01T10:02:00.000Z', event: 'SubagentStop' },
  ]);
  const replayed = reduce(stopped, { ...base, ts: '2026-11-01T10:01:00.000Z', event: 'SubagentStart' });
  assert.equal(replayed.sessions['H:sub-replay'].subagents.child.status, 'done');
  const waiting = run([
    { ...base, ts: '2026-11-01T10:00:00.000Z', event: 'SubagentStart' },
    { ...base, agent_id: undefined, ts: '2026-11-01T10:03:00.000Z', event: 'AssistantText', text: 'Parent activity' },
    { ...base, ts: '2026-11-01T10:01:00.000Z', event: 'Notification', message: 'Need input' },
  ]);
  assert.equal(waiting.sessions['H:sub-replay'].subagents.child.status, 'waiting');
});

test("text fields are truncated and the trail is capped at 200", () => {
  const long = "x".repeat(2000);
  const base = { host: "H", session_id: "x" };
  let st = run([
    { ...base, ts: "2026-11-01T10:00:00.000Z", event: "UserPromptSubmit", prompt: long },
    { ...base, ts: "2026-11-01T10:00:01.000Z", event: "Stop", last_assistant_message: long },
    { ...base, ts: "2026-11-01T10:00:02.000Z", event: "PreToolUse", tool_name: "Bash", tool_input: { command: long } },
    { ...base, ts: "2026-11-01T10:00:03.000Z", event: "PostToolUse", tool_name: "Bash", tool_response: { stdout: long } },
  ]);
  const ses = st.sessions["H:x"];
  assert.equal(ses.ask.length, 300);
  assert.equal(ses.last_message.length, 500);
  assert.equal(ses.trail.find((t) => t.kind === "tool").text.length, 120);
  assert.equal(ses.trail.find((t) => t.kind === "tool_done").text.length, 160);
  for (let i = 0; i < 250; i++) {
    st = reduce(st, { ...base, ts: "2026-11-01T11:00:00.000Z", event: "PostToolUse", tool_name: "Read", tool_response: String(i) });
  }
  assert.equal(st.sessions["H:x"].trail.length, 200);
  assert.equal(st.sessions["H:x"].trail.at(-1).text, "249");
});

test("reduce does not mutate its input", () => {
  const before = emptyState();
  const frozen = JSON.stringify(before);
  reduce(before, load("main-pc-session.jsonl")[0]);
  assert.equal(JSON.stringify(before), frozen);
});

test("events carrying agent_id route to the subagent, never the parent status", () => {
  const base = [{ host: "H", session_id: "parent", event: "UserPromptSubmit", prompt: "go", ts: "2026-01-01T00:00:00Z" }];
  const st = run([
    ...base,
    { host: "H", session_id: "parent", event: "Stop", agent_id: "child", last_assistant_message: "child finished" },
    { host: "H", session_id: "parent", event: "UserPromptSubmit", agent_id: "child", prompt: "sub ask" },
    { host: "H", session_id: "parent", event: "SessionStart", agent_id: "child", source: "startup" },
    { host: "H", session_id: "parent", event: "SessionEnd", agent_id: "child", reason: "bye" },
  ]);
  const ses = st.sessions["H:parent"];
  const child = ses.subagents.child;
  assert.equal(ses.status, "working");
  assert.equal(ses.last_message, null);
  assert.equal(ses.ask, "go");
  assert.equal(ses.trail.length, 1);
  assert.equal(child.last_message, "child finished");
  assert.equal(child.status, "working");
  assert.deepEqual(child.trail.map((t) => t.kind), ["message", "ask", "start", "end"]);
});

const ev = (event, extra = {}) => ({ host: "H", session_id: "w", ts: "2026-01-01T00:00:00Z", event, ...extra });

test("AssistantText adds a say entry (500 chars) without changing status", () => {
  const long = "y".repeat(900);
  const st = run([
    ev("UserPromptSubmit", { prompt: "go" }),
    ev("AssistantText", { text: long }),
    ev("AssistantText", { text: "from child", agent_id: "kid" }),
  ]);
  const ses = st.sessions["H:w"];
  assert.equal(ses.status, "working");
  const say = ses.trail.filter((t) => t.kind === "say");
  assert.equal(say.length, 1);
  assert.equal(say[0].text.length, 500);
  assert.equal(say[0].iteration, 1);
  const kid = ses.subagents.kid;
  assert.deepEqual(kid.trail.map((t) => [t.kind, t.text]), [["say", "from child"]]);
  assert.equal(kid.trail[0].agent_id, "kid");
  assert.equal(ses.trail.length, 2);
});

test("Notification sets waiting with a reason until the next prompt or tool use", () => {
  const msg = "m".repeat(400);
  let st = run([ev("UserPromptSubmit", { prompt: "go" }), ev("Notification", { ts: "2026-11-01T10:00:01.000Z", message: msg, notification_type: "permission_prompt" })]);
  let ses = st.sessions["H:w"];
  assert.equal(ses.status, "waiting");
  assert.equal(ses.waiting_reason.length, 300);
  st = reduce(st, ev("PreToolUse", { ts: "2026-11-01T10:00:02.000Z", tool_name: "Bash", tool_input: { command: "ls" } }));
  ses = st.sessions["H:w"];
  assert.equal(ses.status, "working");
  assert.equal(ses.waiting_reason, null);
  st = run([ev("Notification", { ts: "2026-11-01T10:00:03.000Z", message: "idle too long" })], st);
  assert.equal(st.sessions["H:w"].status, "waiting");
  st = reduce(st, ev("UserPromptSubmit", { ts: "2026-11-01T10:00:04.000Z", prompt: "again" }));
  assert.equal(st.sessions["H:w"].status, "working");
  assert.equal(st.sessions["H:w"].waiting_reason, null);
});

test("agent-scoped Notification only touches the subagent trail", () => {
  const st = run([ev("UserPromptSubmit", { prompt: "go" }), ev("Notification", { message: "kid asks", agent_id: "kid" })]);
  const ses = st.sessions["H:w"];
  assert.equal(ses.status, "working");
  assert.equal(ses.waiting_reason, null);
  assert.equal(ses.trail.length, 1);
  assert.equal(ses.subagents.kid.trail[0].text, "kid asks");
});

test("iterations count prompts and every trail entry carries the current value", () => {
  const st = run([
    ev("SessionStart", { source: "startup" }),
    ev("UserPromptSubmit", { prompt: "one" }),
    ev("PreToolUse", { tool_name: "Read", tool_input: { file_path: "a" } }),
    ev("UserPromptSubmit", { agent_id: "kid", prompt: "sub" }),
    ev("UserPromptSubmit", { prompt: "two" }),
    ev("AssistantText", { text: "hi", agent_id: "kid" }),
  ]);
  const ses = st.sessions["H:w"];
  assert.equal(ses.iterations, 2);
  assert.deepEqual(ses.trail.map((t) => t.iteration), [0, 1, 1, 2]);
  assert.deepEqual(ses.subagents.kid.trail.map((t) => t.iteration), [1, 2]);
});

test("fixture carries say and Notification events", () => {
  const ses = run(load("main-pc-session.jsonl")).sessions["MAIN-PC:s-main-1"];
  assert.equal(ses.iterations, 1);
  assert.ok(ses.trail.some((t) => t.kind === "say" && t.text.startsWith("Looking at")));
  assert.ok(ses.trail.some((t) => t.kind === "message" && /permission/.test(t.text)));
  assert.equal(ses.waiting_reason, null);
});

test("system-notification prompts keep the previous real ask", () => {
  const ses = run([
    ev("UserPromptSubmit", { prompt: "real ask" }),
    ev("UserPromptSubmit", { prompt: "  <task-notification>done</task-notification>" }),
  ]).sessions["H:w"];
  assert.equal(ses.ask, "real ask");
  assert.equal(ses.iterations, 2);
  assert.ok(ses.trail.some((t) => t.kind === "ask" && t.text === "Continuing"));
  const only = run([ev("UserPromptSubmit", { prompt: "<task-notification>x</task-notification>" })]).sessions["H:w"];
  assert.equal(only.ask, null);
  assert.equal(only.ask_at, null);
  assert.equal(run([ev("UserPromptSubmit", { prompt: "real ask" })]).sessions["H:w"].ask, "real ask");
});

test("crew dispatched by a foreman parents to the foreman", () => {
  const ses = run([
    ev("PreToolUse", { tool_name: "Agent", tool_input: { subagent_type: "foreman", prompt: "p" } }),
    ev("SubagentStart", { agent_id: "f1", agent_type: "foreman" }),
    ev("PreToolUse", { agent_id: "f1", tool_name: "Agent", tool_input: { subagent_type: "foreman-builder", prompt: "q" } }),
    ev("SubagentStart", { agent_id: "c1", agent_type: "foreman-builder" }),
  ]).sessions["H:w"];
  assert.equal(ses.subagents.f1.parent, "H:w");
  assert.equal(ses.subagents.c1.parent, "f1");
});

test('assistant usage accumulates once on its owner and tracks the latest model', () => {
  let state = run([
    ev('AssistantText', { model: 'claude-opus-5-5', git_branch: 'canopy-v1', usage: { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 300, cache_creation_input_tokens: 40 } }),
    ev('AssistantText', { agent_id: 'kid', model: 'claude-haiku-5-5', usage: { input_tokens: 7, output_tokens: 8 } }),
  ]);
  const before = JSON.stringify(state);
  const next = reduce(state, ev('AssistantText', { model: 'claude-sonnet-5-5', text: 'done', usage: { input_tokens: 1, output_tokens: 2, cache_read_input_tokens: 3, cache_creation_input_tokens: 4 } }));
  assert.equal(JSON.stringify(state), before);
  const session = next.sessions['H:w'];
  assert.deepEqual(session.tokens, { input: 101, output: 22, cacheRead: 303, cacheWrite: 44, cacheWrite1h: 0 });
  assert.equal(session.model, 'claude-sonnet-5-5');
  assert.equal(session.git_branch, 'canopy-v1');
  assert.deepEqual(session.subagents.kid.tokens, { input: 7, output: 8, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 });
  assert.equal(session.subagents.kid.model, 'claude-haiku-5-5');
  assert.equal(session.trail.length, 1);
  assert.equal(session.subagents.kid.trail.length, 0);
});

test('missing and invalid usage keeps totals finite and preserves model', () => {
  const session = run([
    ev('AssistantText', { model: 'claude-opus-5-5', usage: { input_tokens: 10 } }),
    ev('AssistantText', { usage: { input_tokens: -3, output_tokens: '9', cache_read_input_tokens: Infinity, cache_creation_input_tokens: NaN } }),
    ev('AssistantText', { text: 'legacy line' }),
  ]).sessions['H:w'];
  assert.deepEqual(session.tokens, { input: 10, output: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 });
  assert.equal(session.model, 'claude-opus-5-5');
});

test('workers can wait and resume without changing the session status', () => {
  const state = run([ev('SubagentStart', { agent_id: 'kid' }), ev('Notification', { ts: '2026-11-01T10:00:01.000Z', agent_id: 'kid', message: 'Waiting for permission' })]);
  assert.equal(state.sessions['H:w'].subagents.kid.status, 'waiting');
  assert.equal(state.sessions['H:w'].status, 'idle');
  const next = reduce(state, ev('PreToolUse', { ts: '2026-11-01T10:00:02.000Z', agent_id: 'kid', tool_name: 'Read' }));
  assert.equal(next.sessions['H:w'].subagents.kid.status, 'working');
});

test('message usage is counted once across content blocks, replay and serialized state', () => {
  const first = ev('AssistantText', { message_id: 'm1', model: 'claude-opus-5-5', text: 'first block', usage: { input_tokens: 100, output_tokens: 20 } });
  const second = { ...first, text: 'second block' };
  const later = { ...first, message_id: 'm2', model: 'claude-sonnet-5-5', text: 'later message' };
  const state = run([first, second, later]);
  const replayed = run([first, second, later], JSON.parse(JSON.stringify(state)));
  const session = replayed.sessions['H:w'];
  assert.equal(session.tokens.input, 200);
  assert.equal(session.tokens.output, 40);
  assert.deepEqual(session.tokensByModel, state.sessions['H:w'].tokensByModel);
  assert.equal(session.model, 'claude-sonnet-5-5');
  assert.ok(session.trail.some(t => t.text === 'first block'));
  assert.ok(session.trail.some(t => t.text === 'second block'));
  assert.equal(run([first, second, later, first, second, later]).sessions['H:w'].tokens.input, 200);
});

test('message dedupe is scoped to the owning session and subagent, beyond the trail cap', () => {
  const message = ev('AssistantText', { message_id: 'same', usage: { input_tokens: 3 } });
  const state = run([message, { ...message, agent_id: 'kid' }, { ...message, agent_id: 'kid' }, { ...message, session_id: 'other' }, { ...message, host: 'OTHER' },
    ...Array.from({ length: 205 }, (_, i) => ({ ...message, message_id: `m${i}`, text: `${i}` })), message]);
  assert.equal(state.sessions['H:w'].tokens.input, 618);
  assert.equal(state.sessions['H:w'].subagents.kid.tokens.input, 3);
  assert.equal(state.sessions['H:other'].tokens.input, 3);
  assert.equal(state.sessions['OTHER:w'].tokens.input, 3);
});

test('model switches preserve each owner\'s history and price both cache write durations', () => {
  const usage = { input_tokens: 1_000_000, output_tokens: 1_000_000, cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: 3_000_000,
    cache_creation: { ephemeral_5m_input_tokens: 1_000_000, ephemeral_1h_input_tokens: 2_000_000 } };
  const events = ['claude-opus-5-5', 'claude-sonnet-5-5'].map((model, i) => ev('AssistantText', { message_id: `m${i}`, model, usage }));
  const session = run([...events, ...events.map(e => ({ ...e, agent_id: 'kid' }))]).sessions['H:w'];
  for (const owner of [session, session.subagents.kid]) {
    assert.equal(owner.model, 'claude-sonnet-5-5');
    const bucket = { input: 1_000_000, output: 1_000_000, cacheRead: 1_000_000, cacheWrite: 1_000_000, cacheWrite1h: 2_000_000 };
    assert.deepEqual(owner.tokensByModel, { 'claude-opus-5-5': bucket, 'claude-sonnet-5-5': bucket });
    assert.deepEqual(owner.tokens, Object.fromEntries(Object.entries(bucket).map(([k, v]) => [k, v * 2])));
    assert.ok(Math.abs(costOf(owner.model, owner.tokens, owner.tokensByModel) - 67.8) < 1e-10);
  }
});

test('cache writes use explicit durations or legacy total without counting the total twice', () => {
  const session = run([
    ev('AssistantText', { usage: { cache_creation_input_tokens: 20 } }),
    ev('AssistantText', { usage: { cache_creation_input_tokens: 30, cache_creation: { ephemeral_1h_input_tokens: 30, ephemeral_5m_input_tokens: 0 } } }),
    ev('AssistantText', { usage: { cache_creation_input_tokens: 40, cache_creation: { ephemeral_1h_input_tokens: 15 } } }),
    ev('AssistantText', { usage: { cache_creation: { ephemeral_5m_input_tokens: 5, ephemeral_1h_input_tokens: 7 } } }),
  ]).sessions['H:w'];
  assert.equal(session.tokens.cacheWrite, 50);
  assert.equal(session.tokens.cacheWrite1h, 52);
  assert.equal(costOf('claude-opus-5-5', { cacheWrite1h: 1_000_000 }), 8);
  assert.equal(costOf('claude-opus-5-5', { cacheWrite: 1_000_000 }), 5);
  assert.equal(costOf('claude-sonnet-5-5', { cacheWrite1h: 1_000_000 }), 4);
  assert.equal(costOf('claude-haiku-5-5', { cacheWrite1h: 1_000_000 }), 0.2);
});

test('legacy totals keep their original model when a new model starts', () => {
  const state = run([ev('AssistantText', { model: 'claude-opus-5-5', usage: { input_tokens: 1_000_000 } })]);
  const legacy = state.sessions['H:w'];
  delete legacy.tokensByModel;
  delete legacy.usageMessageIds;
  delete legacy.tokens.cacheWrite1h;
  const session = reduce(state, ev('AssistantText', { model: 'claude-sonnet-5-5', usage: { input_tokens: 1_000_000 } })).sessions['H:w'];
  assert.equal(session.tokens.input, 2_000_000);
  assert.equal(costOf(session.model, session.tokens, session.tokensByModel), 6);
  assert.equal(costOf('claude-opus-5-5', legacy.tokens), 4);
});

test("reduceAll folds events into one copy and matches reduce event by event", () => {
  const events = [...load("main-pc-session.jsonl"), ...load("stream-pc-session.jsonl")];
  const start = run(events.slice(0, 3));
  const before = JSON.stringify(start);
  assert.deepEqual(reduceAll(start, events.slice(3)), run(events.slice(3), start));
  assert.equal(JSON.stringify(start), before, "the input state is not changed");
  assert.deepEqual(reduceAll(emptyState(), []), emptyState());
});

const at = (s) => `2026-11-01T10:00:${String(s).padStart(2, "0")}.000Z`;

test("finishing one of two parallel tools keeps the other on show", () => {
  const ses = run([
    ev("PreToolUse", { ts: at(1), tool_name: "Read", tool_use_id: "A", tool_input: { file_path: "a" } }),
    ev("PreToolUse", { ts: at(2), tool_name: "Read", tool_use_id: "B", tool_input: { file_path: "b" } }),
    ev("PostToolUse", { ts: at(3), tool_name: "Read", tool_use_id: "A" }),
  ]).sessions["H:w"];
  assert.equal(ses.current_tool?.tool_use_id, "B");
  assert.equal(run([ev("PreToolUse", { tool_name: "Read", tool_use_id: "A" }), ev("PostToolUse", { tool_name: "Read", tool_use_id: "A" })]).sessions["H:w"].current_tool, null);
});

test("a prompt that starts with < is still the person's ask", () => {
  const ses = run([ev("UserPromptSubmit", { prompt: "<div> is not centered, fix it" })]).sessions["H:w"];
  assert.equal(ses.ask, "<div> is not centered, fix it");
  assert.equal(ses.typed, true);
  for (const p of ["<command-name>/clear</command-name>", "<local-command-stdout>ok</local-command-stdout>", "<system-reminder>x</system-reminder>"]) {
    const app = run([ev("UserPromptSubmit", { prompt: p })]).sessions["H:w"];
    assert.equal(app.ask, null, p);
    assert.equal(app.typed, false, p);
  }
});

test("a compact or resume SessionStart keeps the chat's start time, and a compact keeps it working", () => {
  const st = run([
    ev("SessionStart", { ts: at(0), source: "startup" }),
    ev("UserPromptSubmit", { ts: at(1), prompt: "long job" }),
    ev("SessionStart", { ts: at(2), source: "compact" }),
  ]);
  assert.equal(st.sessions["H:w"].started, at(0));
  assert.equal(st.sessions["H:w"].status, "working");
  const resumed = reduce(st, ev("SessionStart", { ts: at(3), source: "resume" }));
  assert.equal(resumed.sessions["H:w"].started, at(0));
  assert.equal(resumed.sessions["H:w"].status, "idle");
  assert.equal(run([ev("AssistantText", { ts: at(5), text: "x" }), ev("SessionStart", { ts: at(4) })]).sessions["H:w"].started, at(4));
});

test("an approved permission prompt clears when the tool finishes or the turn ends", () => {
  const asked = run([
    ev("UserPromptSubmit", { ts: at(0), prompt: "go" }),
    ev("PreToolUse", { ts: at(1), tool_name: "Bash", tool_use_id: "t", tool_input: { command: "ls" } }),
    ev("Notification", { ts: at(2), message: "Claude needs your permission to use Bash" }),
  ]);
  assert.equal(asked.sessions["H:w"].status, "waiting");
  const ran = reduce(asked, ev("PostToolUse", { ts: at(3), tool_name: "Bash", tool_use_id: "t" })).sessions["H:w"];
  assert.equal(ran.status, "working");
  assert.equal(ran.waiting_reason, null);
  const typed = run([ev("Notification", { ts: at(2), notification_type: "permission_prompt", message: "Allow?" }), ev("Stop", { ts: at(3) })], asked);
  assert.equal(typed.sessions["H:w"].status, "idle");
  const idle = run([ev("Notification", { ts: at(4), notification_type: "idle_prompt", message: "waiting" }), ev("PostToolUse", { ts: at(5) })], typed);
  assert.equal(idle.sessions["H:w"].status, "waiting");
});

test("a dispatch with no subagent type goes to the general-purpose worker; Task and PowerShell get summaries", () => {
  const ses = run([
    ev("PreToolUse", { ts: at(0), tool_name: "Agent", tool_input: { description: "look", prompt: "Reason: cheap\nfind it" } }),
    ev("SubagentStart", { ts: at(1), agent_id: "g", agent_type: "general-purpose" }),
    ev("PreToolUse", { ts: at(2), tool_name: "Task", tool_input: { description: "old name", subagent_type: "x", prompt: "p" } }),
    ev("PreToolUse", { ts: at(3), tool_name: "PowerShell", tool_input: { command: "Get-ChildItem C:/x", description: "List files" } }),
  ]).sessions["H:w"];
  assert.equal(ses.subagents.g.reason, "cheap");
  assert.equal(ses.subagents.g.description, "look");
  assert.equal(ses.pending_dispatches.length, 1);
  assert.equal(ses.pending_dispatches[0].description, "old name");
  assert.ok(ses.trail.some((t) => t.kind === "tool" && t.text === "old name"));
  assert.equal(ses.current_tool.summary, "List files");
  assert.equal(ses.current_tool.command, "Get-ChildItem C:/x");
});

test("reduce copies only the session an event touches", () => {
  const state = run([ev("UserPromptSubmit", { session_id: "a", prompt: "one" }), ev("UserPromptSubmit", { session_id: "b", prompt: "two" })]);
  const before = JSON.stringify(state);
  const next = reduce(state, ev("Stop", { session_id: "a", ts: at(1) }));
  assert.equal(JSON.stringify(state), before);
  assert.equal(next.sessions["H:b"], state.sessions["H:b"]);
  assert.notEqual(next.sessions["H:a"], state.sessions["H:a"]);
  const stale = markStale(state, "2026-01-01T01:00:00.000Z");
  assert.equal(JSON.stringify(state), before);
  assert.equal(stale.sessions["H:a"].status, "stale");
});

test("a worker's folder does not move the chat, and a temp-folder worker does not hide it", () => {
  const ses = run([
    ev("UserPromptSubmit", { ts: at(0), cwd: "C:/Users/j/Documents/Personal/canopy", prompt: "go" }),
    ev("AssistantText", { ts: at(1), agent_id: "kid", cwd: "C:/Users/j/AppData/Local/Temp/scratch", text: "hi" }),
  ]).sessions["H:w"];
  assert.equal(ses.project, "canopy");
  assert.equal(ses.headless, false);
  assert.equal(run([ev("PreToolUse", { agent_id: "kid", cwd: "C:/x/proj", tool_name: "Read" })]).sessions["H:w"].project, "proj");
});

test("workers stop for good: same-millisecond SubagentStop, the chat's SessionEnd, and thirty quiet minutes", () => {
  const tie = run([ev("PreToolUse", { ts: at(1), agent_id: "k", tool_name: "Read" }), ev("SubagentStop", { ts: at(1), agent_id: "k" })]);
  assert.equal(tie.sessions["H:w"].subagents.k.status, "done");
  const ended = run([ev("PreToolUse", { ts: at(1), agent_id: "k", tool_name: "Read" }), ev("SessionEnd", { ts: at(2) })]).sessions["H:w"].subagents.k;
  assert.equal(ended.status, "done");
  assert.equal(ended.current_tool, null);
  const quiet = run([ev("PreToolUse", { ts: at(1), agent_id: "k", tool_name: "Read" }), ev("Stop", { ts: at(2) })]);
  assert.equal(markStale(quiet, "2026-11-01T10:20:00.000Z"), quiet);
  const marked = markStale(quiet, "2026-11-01T10:40:00.000Z");
  assert.equal(marked.sessions["H:w"].subagents.k.status, "done");
  assert.equal(quiet.sessions["H:w"].subagents.k.status, "working");
  const back = reduce(marked, ev("PreToolUse", { ts: "2026-11-01T10:41:00.000Z", agent_id: "k", tool_name: "Read" }));
  assert.equal(back.sessions["H:w"].subagents.k.status, "working");
});

test("live events keep a headless value the server corrected", () => {
  const served = run([ev("UserPromptSubmit", { ts: at(0), prompt: "---\nnode_id: n1\n---" })]);
  assert.equal(served.sessions["H:w"].headless, true);
  served.sessions["H:w"].headless = false;
  assert.equal(reduce(served, ev("PreToolUse", { ts: at(1), tool_name: "Read" })).sessions["H:w"].headless, false);
  const typed = run([ev("UserPromptSubmit", { ts: at(0), prompt: "hello" })]);
  typed.sessions["H:w"].headless = true;
  assert.equal(reduce(typed, ev("Stop", { ts: at(1) })).sessions["H:w"].headless, true);
  assert.equal(run([ev("UserPromptSubmit", { ts: at(2), prompt: "/loop again" })], served).sessions["H:w"].headless, false);
});

test("macOS and bare Windows temp folders back up other evidence of a background run", () => {
  for (const cwd of ["/private/var/folders/ab/T/x", "/var/folders/ab/T", "C:\\Users\\j\\AppData\\Local\\Temp", "/tmp", "/private/tmp/x"]) {
    assert.equal(run([ev("SessionStart", { cwd, source: "startup" }), ev("UserPromptSubmit", { cwd, prompt: "hi" })]).sessions["H:w"].headless, true, cwd);
    assert.equal(run([ev("SessionStart", { cwd, source: "startup", model: "m" })]).sessions["H:w"].headless, true, `${cwd} before anyone types`);
    assert.equal(run([ev("SessionStart", { cwd, source: "startup", model: "m" }), ev("UserPromptSubmit", { cwd, prompt: "hi" })]).sessions["H:w"].headless, false, `${cwd} typed chat`);
  }
  assert.equal(run([ev("UserPromptSubmit", { cwd: "/Users/j/Temporary", prompt: "hi" })]).sessions["H:w"].headless, false);
});

test("a late older event does not overwrite a newer model", () => {
  const ses = run([ev("SessionStart", { ts: at(5), source: "startup", model: "new" }), ev("AssistantText", { ts: at(1), model: "old", text: "x" })]).sessions["H:w"];
  assert.equal(ses.model, "new");
  assert.equal(run([ev("AssistantText", { ts: at(1), model: "old", text: "x" }), ev("AssistantText", { ts: at(2), model: "newer", text: "y" })]).sessions["H:w"].model, "newer");
});

test("a resumed interactive terminal chat clears print once its entrypoint is cli; claude -p stays headless", () => {
  const events = (entrypoint) => [ev("SessionStart", { ts: at(0), source: "startup", transcript_path: "/u/.claude/projects/-u/w.jsonl" }), ev("UserPromptSubmit", { ts: at(1), prompt: "carry on" }), ev("AssistantText", { ts: at(2), text: "ok", entrypoint })];
  assert.equal(run(events("cli")).sessions["H:w"].headless, false);
  assert.equal(run(events("sdk-cli")).sessions["H:w"].headless, true);
});

test("a prompt that opens with ordinary frontmatter is a chat", () => {
  assert.equal(run([ev("UserPromptSubmit", { prompt: "---\ntitle: my note\n---\nsummarise this" })]).sessions["H:w"].headless, false);
});

test("a prompt in the same millisecond as SessionStart starts the turn; SessionEnd and waits at the latest time count", () => {
  const st = run([ev("SessionStart", { ts: at(0), source: "startup" }), ev("UserPromptSubmit", { ts: at(0), prompt: "go" })]);
  assert.equal(st.sessions["H:w"].status, "working");
  assert.equal(reduce(st, ev("Notification", { ts: at(0), message: "Claude needs your permission to use Bash" })).sessions["H:w"].status, "waiting");
  const done = run([ev("Stop", { ts: at(1) }), ev("SessionEnd", { ts: at(1) })], st);
  assert.equal(done.sessions["H:w"].status, "ended");
});

test("usage message ids keep a recent window", () => {
  const ses = run(Array.from({ length: 700 }, (_, i) => ev("AssistantText", { message_id: `m${i}`, usage: { output_tokens: 1 } }))).sessions["H:w"];
  assert.equal(ses.usageMessageIds.length, 500);
  assert.equal(ses.usageMessageIds.at(-1), "m699");
  assert.equal(ses.tokens.output, 700);
});

test("a parallel tool that finishes does not clear another tool's permission wait", () => {
  const asked = run([
    ev("UserPromptSubmit", { ts: at(0), prompt: "go" }),
    ev("PreToolUse", { ts: at(1), tool_name: "Read", tool_use_id: "a" }),
    ev("PreToolUse", { ts: at(2), tool_name: "Bash", tool_use_id: "b", tool_input: { command: "rm x" } }),
    ev("Notification", { ts: at(3), notification_type: "permission_prompt", message: "Claude needs your permission to use Bash" }),
    ev("PostToolUse", { ts: at(4), tool_name: "Read", tool_use_id: "a" }),
  ]).sessions["H:w"];
  assert.equal(asked.status, "waiting");
  assert.match(asked.waiting_reason, /permission/);
  const approved = run([ev("PostToolUse", { ts: at(5), tool_name: "Bash", tool_use_id: "b" })], { sessions: { "H:w": asked }, updated: at(4) });
  assert.equal(approved.sessions["H:w"].status, "working");
});

test("a SubagentStop older than the worker's latest event does not end it", () => {
  const busy = run([
    ev("SubagentStart", { ts: at(0), agent_id: "k" }),
    ev("PreToolUse", { ts: at(3), agent_id: "k", tool_name: "Read", tool_use_id: "r" }),
    ev("SubagentStop", { ts: at(2), agent_id: "k", last_assistant_message: "first pass" }),
  ]);
  const k = busy.sessions["H:w"].subagents.k;
  assert.equal(k.status, "working");
  assert.equal(k.ended, null);
  const later = reduce(busy, ev("PreToolUse", { ts: at(4), agent_id: "k", tool_name: "Grep" }));
  assert.equal(later.sessions["H:w"].subagents.k.status, "working");
  assert.equal(reduce(later, ev("SubagentStop", { ts: at(5), agent_id: "k" })).sessions["H:w"].subagents.k.status, "done");
});

test("SessionEnd also ends workers the quiet timeout marked done", () => {
  const quiet = run([ev("PreToolUse", { ts: at(1), agent_id: "k", tool_name: "Read" }), ev("Stop", { ts: at(2) })]);
  const marked = markStale(quiet, "2026-11-01T10:40:00.000Z");
  const ended = reduce(marked, ev("SessionEnd", { ts: "2026-11-01T10:41:00.000Z" }));
  assert.equal(ended.sessions["H:w"].subagents.k.ended, "2026-11-01T10:41:00.000Z");
  const late = reduce(ended, ev("PreToolUse", { ts: "2026-11-01T10:42:00.000Z", agent_id: "k", tool_name: "Read" }));
  assert.equal(late.sessions["H:w"].subagents.k.status, "done");
});

test("pending_dispatches keeps the newest 50 when no SubagentStart adopts them", () => {
  const events = Array.from({ length: 120 }, (_, i) => ({
    ts: `2026-01-01T00:00:${String(i % 60).padStart(2, "0")}Z`, host: "H", session_id: "s", hook_event_name: "PreToolUse",
    tool_name: "Agent", tool_use_id: `t${i}`, tool_input: { prompt: "p" },
  }));
  const ses = Object.values(run(events).sessions)[0];
  assert.equal(ses.pending_dispatches.length, 50);
  assert.equal(ses.pending_dispatches[0].tool_use_id, "t70");
  assert.ok(!ses.pending_dispatches.some((d) => d.tool_use_id === "t0"));
});

test("hostile ids never throw or pollute Object.prototype", async () => {
  const { reduceAll, emptyState } = await import("./reduce.mjs");
  const ts = "2026-11-08T00:00:00.000Z";
  const events = [];
  for (const id of ["__proto__", "constructor", "prototype", 5]) {
    events.push({ session_id: id, event: "SessionStart", ts, host: "H" });
    events.push({ session_id: "s", agent_id: id, event: "SubagentStart", ts, host: "H" });
    events.push({ session_id: "s", agent_id: id, event: "PreToolUse", tool_name: "Bash", ts, host: "H" });
  }
  const s = reduceAll(emptyState(), [{ session_id: "s", event: "SessionStart", ts, host: "H" }, ...events]);
  assert.equal(Object.getPrototypeOf(s.sessions["H:s"].subagents), Object.prototype);
  assert.equal(Object.keys(s.sessions["H:s"].subagents).length, 0);
  assert.equal(({}).tool_count, undefined);
  assert.equal(({}).agent_id, undefined);
});

test("a print-mode start (no model) is a background run; interactive and Remote Control starts are chats", () => {
  const start = (extra) => run([ev("SessionStart", { source: "startup", transcript_path: "/u/.claude/projects/-u/w.jsonl", ...extra }), ev("UserPromptSubmit", { prompt: "check the memory notes" })]).sessions["H:w"];
  assert.equal(start({}).headless, true, "claude -p");
  assert.equal(start({ model: "claude-opus-5-5" }).headless, false, "interactive");
  assert.equal(start({ transcript_path: "/u/.claude/projects/-u/w/remote-control/w.jsonl" }).headless, false, "Remote Control");
  const resumed = run([ev("SessionStart", { source: "resume", model: "claude-opus-5-5" })], run([ev("SessionStart", { source: "startup" })]));
  assert.equal(resumed.sessions["H:w"].headless, false, "opened interactively later");
});

test("a background run that needs you stays in Recents: a NEEDS JOSH line, a failure, or a stall", () => {
  const start = ev("SessionStart", { source: "startup", transcript_path: "/u/.claude/projects/-u/w.jsonl" });
  const prompt = ev("UserPromptSubmit", { prompt: "sweep the memory notes" });
  const stop = (text) => ev("Stop", { last_assistant_message: text });
  const clean = run([start, prompt, stop("Swept 40 notes, no conflicts."), ev("SessionEnd")]).sessions["H:w"];
  assert.equal(clean.headless, true, "a receipt stays hidden");
  const flagged = run([start, prompt, stop("Swept 40 notes.\nNEEDS JOSH: two notes disagree on the Dell owner"), ev("SessionEnd")]).sessions["H:w"];
  assert.equal(flagged.headless, false);
  assert.equal(flagged.flag, "NEEDS JOSH: two notes disagree on the Dell owner");
  assert.equal(run([start, prompt, stop("HARNESS PROBLEM: token missing")]).sessions["H:w"].headless, false);
  const failed = run([start, prompt, ev("StopFailure", { error: "rate_limit" })]).sessions["H:w"];
  assert.equal(failed.headless, false);
  assert.equal(failed.flag, "Failed: rate_limit");
  const stalled = markStale(run([start, prompt]), "2026-01-01T00:31:00Z").sessions["H:w"];
  assert.equal(stalled.status, "stale");
  assert.equal(stalled.headless, false);
});
