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
  assert.equal(ask("can i see the current mode"), false);
  assert.equal(reduce(emptyState(), ev({ hook_event_name: "AssistantText", text: "hi", entrypoint: "sdk-cli" })).sessions["MAIN-PC:s1"].headless, false);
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
