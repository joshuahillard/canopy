import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHeadless, readFirstPrompt } from "./headless.mjs";
import { emptyState, reduce } from "../shared/reduce.mjs";

const ts = "2026-11-02T10:00:00.000Z";
const ev = (o) => ({ session_id: "s1", host: "MAIN-PC", ts, ...o });

test("reducer: a run is known by its scripted first prompt; typed chats and missing prompts are not", () => {
  const ask = (prompt) => reduce(emptyState(), ev({ hook_event_name: "UserPromptSubmit", prompt })).sessions["MAIN-PC:s1"].headless;
  assert.equal(ask("You are fresh night session 4 for the qol lane. Read NIGHT-LANE-qol.md"), true);
  assert.equal(ask("/loop Read NIGHT-LANE-board.md"), true);
  assert.equal(ask("Scheduled daily run, 2026-11-02 06:30 on Main-PC. Do your job."), true);
  assert.equal(ask("## Memory Writing Agent: Phase 2 (Consolidation)\n\nYou are a Memory Writing Agent."), true);
  assert.equal(ask("## Memory Writing Agent: bug report"), false);
  assert.equal(ask("can i see the current mode"), false);
  assert.equal(reduce(emptyState(), ev({ hook_event_name: "AssistantText", text: "hi", entrypoint: "sdk-cli" })).sessions["MAIN-PC:s1"].headless, false);
});

test("reducer: automations stay hidden until someone types in them", () => {
  const run = (...events) => events.reduce((s, e) => reduce(s, ev(e)), emptyState()).sessions["MAIN-PC:s1"].headless;
  const habit = { hook_event_name: "UserPromptSubmit", prompt: "<mono>You are Desk</mono>\n<habit_run>You are running one of your habits</habit_run>" };
  assert.equal(run(habit), true);
  assert.equal(run(habit, { hook_event_name: "UserPromptSubmit", prompt: "what did you find?" }), false);
  const canopyHabit = { hook_event_name: "UserPromptSubmit", prompt: "Read Shared Rules.md first. Read-only habit.\n\nIf there is nothing worth reporting, reply with exactly NOTHING_TO_REPORT." };
  assert.equal(run(canopyHabit), true);
  assert.equal(run(canopyHabit, { hook_event_name: "UserPromptSubmit", prompt: "why is that one late?" }), false);
  assert.equal(run({ hook_event_name: "UserPromptSubmit", prompt: "---\nnode_id: jhv-1\ntitle: Work memory sweep prompt\n---\nSweep." }), true);
  assert.equal(run({ hook_event_name: "UserPromptSubmit", prompt: "Scheduled unattended lake refresh for 2026-11-03." }), true);
  assert.equal(run({ hook_event_name: "SessionStart", source: "startup" }, { hook_event_name: "UserPromptSubmit", prompt: "You review a staged git diff", cwd: "/private/tmp/agent-scratch/gate" }), true);
  assert.equal(run({ hook_event_name: "UserPromptSubmit", prompt: "<task-notification>done</task-notification>" }), false);
  assert.equal(run({ hook_event_name: "UserPromptSubmit", prompt: "Scheduled unattended lake refresh." }, { hook_event_name: "UserPromptSubmit", prompt: "This session is being continued from a previous conversation that ran out of context." }), true);
  assert.equal(run({ hook_event_name: "UserPromptSubmit", prompt: "Review this diff", cwd: "/private/tmp" }), false);
});

test("reducer: empty until an ask, text or tool arrives", () => {
  let s = reduce(emptyState(), ev({ hook_event_name: "SessionStart", source: "startup" }));
  assert.equal(s.sessions["MAIN-PC:s1"].empty, true);
  assert.equal(reduce(s, ev({ hook_event_name: "UserPromptSubmit", prompt: "go" })).sessions["MAIN-PC:s1"].empty, false);
  assert.equal(reduce(s, ev({ hook_event_name: "AssistantText", text: "hello" })).sessions["MAIN-PC:s1"].empty, false);
  assert.equal(reduce(s, ev({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "ls" } })).sessions["MAIN-PC:s1"].empty, false);
});

test("server: Canopy-started sessions are chats, transcript fallback fills a missed prompt", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "headless-"));
  try {
    const file = path.join(dir, "s1.jsonl");
    fs.writeFileSync(file, [
      '{"type":"queue-operation"}',
      '{"type":"user","entrypoint":"sdk-cli","message":{"role":"user","content":"You are fresh night session 3 for the board lane."}}',
    ].join("\n"));
    assert.equal(readFirstPrompt(file), "You are fresh night session 3 for the board lane.");
    assert.equal(readFirstPrompt(path.join(dir, "none.jsonl")), null);
    const state = reduce(emptyState(), ev({ hook_event_name: "SessionStart", transcript_path: file }));
    const h = createHeadless();
    assert.equal(h.apply(state, []).sessions["MAIN-PC:s1"].headless, true, "fallback read");
    assert.equal(h.apply(state, ["s1"]).sessions["MAIN-PC:s1"].headless, false, "Canopy-started");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("MonoCode's record wins: an agent-opened chat stays hidden until someone types in it", async () => {
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  const { createMonocodeChats } = await import("./monocodeChats.mjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mono-db-"));
  const file = path.join(dir, "monocode.db");
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE sessions (provider_session_id TEXT, blocks_json TEXT, automation_id TEXT, updated_at INTEGER)");
  const put = db.prepare("INSERT INTO sessions VALUES (?, ?, ?, ?)");
  const agent = { role: "user", text: "Draft a reply", appRequestId: "app-1" };
  put.run("agent", JSON.stringify([agent, { role: "assistant" }]), null, 1);
  put.run("agent-then-typed", JSON.stringify([agent, { role: "user", text: "make it shorter" }]), null, 2);
  put.run("auto", JSON.stringify([{ role: "user", text: "Work memory sweep" }]), "a1", 3);
  put.run("typed", JSON.stringify([{ role: "user", text: "can we fix the folder button" }]), null, 4);
  db.close();
  try {
    const typedIn = createMonocodeChats({ file });
    assert.deepEqual(["agent", "agent-then-typed", "auto", "typed", "other"].map(typedIn), [false, true, false, true, undefined]);
    const state = { sessions: { a: { session_id: "agent", ask: "Draft a reply", headless: false }, b: { session_id: "other", ask: "hi", headless: false } } };
    const out = createHeadless({ read: () => null, typedIn }).apply(state, []);
    assert.equal(out.sessions.a.headless, true);
    assert.equal(out.sessions.b.headless, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("readFirstPrompt accepts JSON whitespace around the user type", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "headless-spaces-"));
  try {
    const file = path.join(dir, "session.jsonl");
    fs.writeFileSync(file, '{ "type" : "user", "message": { "content": "Scheduled unattended check." } }\n');
    assert.equal(readFirstPrompt(file), "Scheduled unattended check.");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("server: a print-mode run hides unless Canopy started it", () => {
  const state = reduce(emptyState(), ev({ hook_event_name: "SessionStart", source: "startup" }));
  const h = createHeadless({ read: () => null });
  assert.equal(h.apply(state, []).sessions["MAIN-PC:s1"].headless, true);
  assert.equal(h.apply(state, ["s1"]).sessions["MAIN-PC:s1"].headless, false);
});
