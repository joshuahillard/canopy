import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHeadless, readEntrypoint } from "./headless.mjs";
import { emptyState, reduce } from "../shared/reduce.mjs";

const ts = "2026-11-02T10:00:00.000Z";
const ev = (o) => ({ session_id: "s1", host: "MAIN-PC", ts, ...o });

test("reducer: entrypoint sdk-cli is headless, cli and missing are not", () => {
  let s = reduce(emptyState(), ev({ hook_event_name: "AssistantText", text: "hi", entrypoint: "sdk-cli" }));
  assert.equal(s.sessions["MAIN-PC:s1"].headless, true);
  s = reduce(emptyState(), ev({ hook_event_name: "AssistantText", text: "hi", entrypoint: "cli" }));
  assert.equal(s.sessions["MAIN-PC:s1"].headless, false);
  s = reduce(emptyState(), ev({ hook_event_name: "UserPromptSubmit", prompt: "go" }));
  assert.equal(s.sessions["MAIN-PC:s1"].headless, false);
  assert.equal(s.sessions["MAIN-PC:s1"].entrypoint, null);
});

test("reducer: empty until an ask, text or tool arrives", () => {
  let s = reduce(emptyState(), ev({ hook_event_name: "SessionStart", source: "startup" }));
  assert.equal(s.sessions["MAIN-PC:s1"].empty, true);
  assert.equal(reduce(s, ev({ hook_event_name: "UserPromptSubmit", prompt: "go" })).sessions["MAIN-PC:s1"].empty, false);
  assert.equal(reduce(s, ev({ hook_event_name: "AssistantText", text: "hello" })).sessions["MAIN-PC:s1"].empty, false);
  assert.equal(reduce(s, ev({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "ls" } })).sessions["MAIN-PC:s1"].empty, false);
});

test("server: Canopy-started sessions are chats, transcript fallback fills the rest", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "headless-"));
  try {
    const file = path.join(dir, "s1.jsonl");
    fs.writeFileSync(file, '{"type":"user","entrypoint":"sdk-cli"}\n');
    assert.equal(readEntrypoint(file), "sdk-cli");
    assert.equal(readEntrypoint(path.join(dir, "none.jsonl")), null);
    const state = reduce(emptyState(), ev({ hook_event_name: "SessionStart", transcript_path: file }));
    const h = createHeadless();
    assert.equal(h.apply(state, []).sessions["MAIN-PC:s1"].headless, true, "fallback read");
    assert.equal(h.apply(state, ["s1"]).sessions["MAIN-PC:s1"].headless, false, "Canopy-started");
    const plain = reduce(emptyState(), ev({ hook_event_name: "SessionStart" }));
    assert.equal(h.apply(plain, []), plain, "missing transcript leaves state alone");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
