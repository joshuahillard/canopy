import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildAntigravityArgs, antigravityCommand, createAntigravityParser } from "./antigravityAdapter.mjs";

const fx = (name) => fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", name), "utf8").split("\n").filter(Boolean);
const run = (name, model = "gemini-4-neon-low") => fx(name).flatMap(createAntigravityParser({ model }));
const step = (o) => JSON.stringify({ event: "step_update", step_update: { conversation_id: "c", ...o } });

test("args per mode: only bypassPermissions skips permission checks, the prompt is never an argument", () => {
  const a = { model: "gemini-4-neon-low" };
  const base = ["--output-format", "stream-json", "--model", "gemini-4-neon-low"];
  // agy runs commands unasked without a mode flag, so Ask me denies edits and commands.
  const ask = [...base, "--mode", "accept-edits", "--settings", '{"permissions":{"deny":["command(*)","write_file(*)"]}}'];
  assert.deepEqual(buildAntigravityArgs({ ...a, mode: "default" }), ask);
  assert.deepEqual(buildAntigravityArgs(a), ask);
  assert.deepEqual(buildAntigravityArgs({ ...a, mode: "unknown" }), ask);
  assert.deepEqual(buildAntigravityArgs({ ...a, mode: "bypassPermissions" }), [...base, "--dangerously-skip-permissions"]);
  assert.deepEqual(buildAntigravityArgs({ ...a, mode: "acceptEdits" }), [...base, "--mode", "accept-edits"]);
  assert.deepEqual(buildAntigravityArgs({ ...a, mode: "auto" }), [...base, "--mode", "auto"]);
  assert.deepEqual(buildAntigravityArgs({ ...a, mode: "plan" }), [...base, "--mode", "plan"]);
  for (const mode of ["default", "acceptEdits", "auto", "plan"]) assert.ok(!buildAntigravityArgs({ ...a, mode }).includes("--dangerously-skip-permissions"), mode);
  assert.ok(!buildAntigravityArgs(a).includes("-p"));
});

test("resume and add-dir args", () => {
  const args = buildAntigravityArgs({ model: "m", mode: "plan", resume: "C1", addDirs: ["/a b", "", "/c"] });
  assert.deepEqual(args.slice(-6), ["--conversation", "C1", "--add-dir", "/a b", "--add-dir", "/c"]);
});

test("the command takes the env override, else the located binary", () => {
  const was = process.env.CANOPY_ANTIGRAVITY;
  process.env.CANOPY_ANTIGRAVITY = "/opt/agy";
  try { assert.deepEqual(antigravityCommand(), ["/opt/agy"]); }
  finally { if (was === undefined) delete process.env.CANOPY_ANTIGRAVITY; else process.env.CANOPY_ANTIGRAVITY = was; }
});

test("plan run: one message per step, tools, summed usage, context size", () => {
  const evs = run("agy-plan.ndjson");
  assert.deepEqual(evs.map((e) => e.type), ["init", "tool_use", "tool_result", "assistant_text", "result"]);
  assert.equal(evs[0].claudeSessionId, "bae5e765-5caf-42b4-9453-32a1ae492156");
  assert.equal(evs[1].name, "read_file");
  assert.equal(evs[2].toolUseId, evs[1].id);
  assert.equal(evs[2].content, "1 lines, 13 bytes");
  assert.equal(evs[3].text, "hello canopy");
  const r = evs[4];
  assert.equal(r.isError, false);
  assert.equal(r.text, "hello canopy");
  assert.deepEqual(r.usage, { input_tokens: 20758, output_tokens: 2969, cache_read_input_tokens: 16101, cache_creation_input_tokens: 0 });
  assert.equal(r.contextTokens, 2600 + 16101);
  assert.equal(r.durationMs, 27023);
});

test("a resumed run reports this turn's usage, not the conversation's cumulative total", () => {
  const evs = run("agy-resume.ndjson");
  const r = evs.at(-1);
  assert.equal(evs.filter((e) => e.type === "assistant_text").length, 1);
  assert.deepEqual(r.usage, { input_tokens: 2675, output_tokens: 262, cache_read_input_tokens: 18699, cache_creation_input_tokens: 0 });
  assert.equal(r.contextTokens, 2675 + 18699);
});

test("deltas of one step make one message; an unfinished step flushes at the result", () => {
  const parse = createAntigravityParser({ model: "m" });
  const out = [
    step({ step_index: 1, state: "ACTIVE", step_type: "agent_response", text_delta: "Hel" }),
    step({ step_index: 1, state: "ACTIVE", step_type: "agent_response", text_delta: "lo " }),
    step({ step_index: 1, state: "DONE", step_type: "agent_response", text_delta: "you" }),
    step({ step_index: 2, state: "ACTIVE", step_type: "agent_response", text_delta: "tail" }),
    JSON.stringify({ event: "result", result: { conversation_id: "c", status: "SUCCESS", response: "x" } }),
  ].flatMap(parse);
  const texts = out.filter((e) => e.type === "assistant_text");
  assert.deepEqual(texts.map((e) => e.text), ["Hello you", "tail"]);
  assert.notEqual(texts[0].messageId, texts[1].messageId);
  assert.equal(out.at(-1).type, "result");
  assert.equal(out.at(-1).usage, null);
});

test("tool ACTIVE, DONE and ERROR map to tool events; an error keeps its first line", () => {
  const evs = run("agy-edits.ndjson");
  const types = evs.map((e) => e.type);
  assert.equal(types.filter((t) => t === "tool_use").length, 2);
  const err = evs.find((e) => e.type === "tool_result" && e.isError);
  assert.match(err.content, /^permission check failed/);
  assert.ok(!err.content.includes("\n"));
  assert.equal(evs.find((e) => e.type === "tool_result" && !e.isError).content, "");
});

test("denied actions become a plain sentence and the result is not an error", () => {
  const evs = run("agy-edits.ndjson");
  const said = evs.filter((e) => e.type === "assistant_text");
  assert.equal(said.length, 1);
  assert.match(said[0].text, /permission mode blocked/);
  assert.match(said[0].text, /Full access/);
  const r = evs.at(-1);
  assert.equal(r.isError, false);
  assert.equal(r.text, null);
});

test("a bad model gives a short error and no session id", () => {
  const evs = run("agy-badmodel.ndjson", "nope-1");
  assert.equal(evs.length, 1);
  assert.equal(evs[0].isError, true);
  assert.ok(!evs[0].text.includes("\n"));
  assert.equal(evs[0].text, "invalid model selection: model nope-1 is not recognized as a known model or custom model in settings");
  assert.equal(evs[0].claudeSessionId, null);
});

test("an empty init conversation id is null; non-JSON lines are ignored", () => {
  const parse = createAntigravityParser({ model: "m" });
  assert.equal(parse(JSON.stringify({ event: "init", conversation_id: "", init: {} }))[0].claudeSessionId, null);
  for (const l of ["", "agy: no output produced", "{broken", "[1]", "null"]) assert.deepEqual(parse(l), [], l);
});

test("a tool our own deny rule refused gets the same sentence, after Gemini's reply", () => {
  const parse = createAntigravityParser({ model: "m" });
  const lines = [
    { event: "step_update", step_update: { conversation_id: "c", step_index: 1, state: "ERROR", step_type: "tool", tool_name: "run_command", tool_info: { name: "run_command", error: { message: "permission check failed for unsandboxed \"node -v\": Matches user-configured deny rule." } } } },
    { event: "step_update", step_update: { conversation_id: "c", step_index: 2, state: "DONE", step_type: "agent_response", text_delta: "Blocked." } },
    { event: "result", result: { conversation_id: "c", status: "SUCCESS", response: "Blocked." } },
  ];
  const said = lines.flatMap((l) => parse(JSON.stringify(l))).filter((e) => e.type === "assistant_text").map((e) => e.text);
  assert.equal(said.length, 2);
  assert.match(said[1], /permission mode blocked/);
});
