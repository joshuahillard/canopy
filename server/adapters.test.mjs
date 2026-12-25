import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildCodexArgs, codexConfig, createCodexParser, cliCommand } from "./codexAdapter.mjs";
import { parseLine, userMessage } from "./claudeAdapter.mjs";
import { buildCursorArgs, createCursorParser } from "./cursorAdapter.mjs";
import { engineOf, validModel, buildSpawnArgs, SESSION_MODES } from "./claudeAdapter.mjs";
import { createSessionManager } from "./sessions.mjs";

const fx = (name) => fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", name), "utf8").split("\n").filter(Boolean);

test("engineOf routes by prefix", () => {
  assert.equal(engineOf("claude-opus-5-5"), "claude");
  assert.equal(engineOf(undefined), "claude");
  assert.equal(engineOf("claude-future-9[1m]"), "claude");
  for (const m of ["gpt-6-luna", "o4-mini", "codex-mini"]) assert.equal(engineOf(m), "codex", m);
  for (const m of ["composer-2.5", "grok-4.7-high", "cursor-grok-5"]) assert.equal(engineOf(m), "cursor", m);
  for (const m of ["gemini-4-neon-low", "gemini-4-carbon-high"]) assert.equal(engineOf(m), "antigravity", m);
  assert.equal(engineOf("llama-3"), null);
});

test("validModel accepts discovered ids and rejects bad ones", () => {
  for (const ok of ["gpt-7", "o3", "composer-3", "grok-5-fast", "claude-opus-9[1m]"]) assert.equal(validModel(ok), true, ok);
  for (const bad of ["", 5, null, undefined, "gpt 6", "gpt-6;rm", "gpt-6/x", "llama-3", "claude-$x"]) assert.equal(validModel(bad), false, String(bad));
});

test("Claude family aliases are valid and an answering turn reports its model", () => {
  for (const m of ["opus", "fable", "sonnet", "haiku", "opus[1m]"]) assert.ok(validModel(m), m);
  assert.ok(!validModel("Opus"));
  const line = (rec) => parseLine(JSON.stringify(rec)).filter((e) => e.type === "model");
  assert.deepEqual(line({ type: "assistant", message: { model: "claude-opus-5-6", content: [] } }), [{ type: "model", model: "claude-opus-5-6" }]);
  assert.deepEqual(line({ type: "assistant", parent_tool_use_id: "t1", message: { model: "claude-haiku-5-5", content: [] } }), []);
  assert.deepEqual(line({ type: "assistant", message: { model: "<synthetic>", content: [] } }), []);
});

test("codex args include image flags", () => {
  const args = buildCodexArgs({ model: "gpt-6-luna", cwd: "C:/w", images: ["C:/a.png"] });
  const i = args.indexOf("-i");
  assert.ok(i >= 0);
  assert.equal(args[i + 1], "C:/a.png");
});

test("userMessage appends image content blocks after text", () => {
  const m = userMessage("prompt", [{ type: "image", source: { type: "base64", media_type: "image/png", data: "x" } }]);
  assert.deepEqual(m.message.content.map((b) => b.type), ["text", "image"]);
});

test("codex args per mode and resume", () => {
  const a = { model: "gpt-6-luna", cwd: "C:/w", config: {} };
  assert.deepEqual(buildCodexArgs({ ...a, mode: "plan" }), ["exec", "--json", "-m", "gpt-6-luna", "--skip-git-repo-check", "-C", "C:/w", "-s", "read-only"]);
  assert.deepEqual(buildCodexArgs({ ...a, mode: "default" }).slice(-2), ["-s", "workspace-write"]);
  assert.deepEqual(buildCodexArgs({ ...a, mode: "acceptEdits" }).slice(-2), ["-s", "workspace-write"]);
  assert.equal(buildCodexArgs({ ...a, mode: "bypassPermissions" }).at(-1), "--dangerously-bypass-approvals-and-sandbox");
  const r = buildCodexArgs({ ...a, mode: "plan", resume: "T1" });
  assert.deepEqual(r, ["exec", "resume", "T1", "--json", "-m", "gpt-6-luna", "--skip-git-repo-check", "-c", 'sandbox_mode="read-only"']);
  assert.deepEqual(buildCodexArgs({ ...a, resume: "T1" }).slice(-2), ["-c", 'sandbox_mode="workspace-write"']);
  assert.equal(buildCodexArgs({ ...a, mode: "bypassPermissions", resume: "T1" }).at(-1), "--dangerously-bypass-approvals-and-sandbox");
});

test("codex events map to normalized events", () => {
  const parse = createCodexParser({ model: "gpt-6-luna" });
  const evs = fx("codex-turn.jsonl").flatMap(parse);
  assert.deepEqual(evs.map((e) => e.type), ["init", "assistant_text", "tool_use", "tool_result", "assistant_text", "result"]);
  assert.equal(evs[0].claudeSessionId, "01a1998d-97f1-7b60-b823-3c7c0e7483f9");
  assert.equal(evs[0].model, "gpt-6-luna");
  assert.deepEqual(evs[2], { type: "tool_use", messageId: null, id: "item_1", name: "Bash", input: { command: "pwsh -Command echo hi" } });
  assert.equal(evs[3].content, "hi\r\n");
  assert.equal(evs[3].isError, false);
  assert.equal(evs[5].text, "done");
  assert.deepEqual(evs[5].usage, { input_tokens: 41642 - 27904, output_tokens: 78, cache_read_input_tokens: 27904, cache_creation_input_tokens: 0 });
});

test("codex failed command and turn failure", () => {
  const parse = createCodexParser({ model: "m" });
  const [use, res] = parse('{"type":"item.completed","item":{"id":"i","type":"command_execution","command":"x","aggregated_output":"bad","exit_code":2,"status":"failed"}}');
  assert.equal(use.type, "tool_use");
  assert.equal(res.isError, true);
  assert.equal(parse('{"type":"turn.failed","error":{"message":"nope"}}')[0].isError, true);
  assert.deepEqual(parse("not json"), []);
});

test("a resumed codex turn sets the active profile's sandbox and keeps config.toml's writable roots", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "codex-home-"));
  fs.writeFileSync(path.join(home, "config.toml"), 'profile = "work"\n\n[sandbox_workspace_write]\nwritable_roots = ["/shared", \'/data\', \'C:\\data\', "D:\\\\out",]\n\n[profiles.work]\nsandbox_mode = "workspace-write"\n');
  const config = codexConfig({ CODEX_HOME: home });
  assert.deepEqual(config, { profile: "work", roots: ["/shared", "/data", "C:\\data", "D:\\out"] });
  const r = buildCodexArgs({ model: "m", cwd: "/w", mode: "plan", resume: "T1", addDirs: ["/att"], config });
  assert.ok(r.includes('sandbox_mode="read-only"') && r.includes('profiles.work.sandbox_mode="read-only"'));
  assert.ok(r.includes('sandbox_workspace_write.writable_roots=["/shared","/data","C:\\\\data","D:\\\\out","/att"]'));
  assert.deepEqual(codexConfig({ CODEX_HOME: path.join(home, "none") }), {});
});

test("cursor args per mode and resume", () => {
  const a = { model: "composer-2.5", cwd: "C:/w", prompt: "hi" };
  assert.deepEqual(buildCursorArgs({ ...a, mode: "default" }), ["-p", "--trust", "--workspace", "C:/w", "--model", "composer-2.5", "--output-format", "stream-json"]);
  assert.ok(buildCursorArgs({ ...a, mode: "bypassPermissions" }).includes("--force"));
  for (const mode of ["default", "acceptEdits", "auto"]) assert.ok(!buildCursorArgs({ ...a, mode }).includes("--force"), `${mode} never runs commands unasked`);
  const plan = buildCursorArgs({ ...a, mode: "plan", resume: "C1" });
  assert.ok(plan.includes("--mode=ask") && !plan.includes("--force"));
  assert.deepEqual(plan.slice(-2), ["--resume", "C1"]);
  assert.ok(!plan.includes("hi"), "the prompt goes on stdin");
});

test("cursor events map to normalized events", () => {
  const parse = createCursorParser({ model: "composer-2.5" });
  const evs = fx("cursor-turn.jsonl").flatMap(parse);
  assert.deepEqual(evs.map((e) => e.type), ["init", "tool_use", "tool_result", "tool_result", "assistant_text", "result"]);
  assert.equal(evs[0].model, "composer-2.5");
  assert.equal(evs[1].name, "Read");
  assert.equal(evs[2].content, "hello");
  assert.equal(evs[3].isError, true);
  assert.equal(evs[5].text, "hello");
  assert.equal(evs[5].durationMs, 1670);
  assert.equal(evs[5].claudeSessionId, "96be5974-deff-49e9-9dbc-dff9b52db6f7");
  assert.deepEqual(evs[5].usage, { input_tokens: 9155, output_tokens: 51, cache_read_input_tokens: 3296, cache_creation_input_tokens: 0 });
});

test("a chat cannot change to another engine and bad ids are rejected", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aw-eng-"));
  try {
    const dir = path.join(root, "s");
    fs.mkdirSync(dir);
    const meta = (id, model) => JSON.stringify({ id, cwd: root, model, mode: "plan", title: "t", status: "stopped", created: "x", last: "x" });
    fs.writeFileSync(path.join(dir, "a.json"), meta("a", "gpt-6-luna"));
    fs.writeFileSync(path.join(dir, "b.json"), meta("b", "claude-opus-5-5"));
    const m = createSessionManager({ dir });
    assert.throws(() => m.update("a", { model: "composer-2.5" }), (e) => e.status === 400 && e.message === "model belongs to another engine");
    assert.throws(() => m.update("b", { model: "gpt-6-luna" }), (e) => e.status === 400);
    assert.throws(() => m.update("a", { model: "" }), (e) => e.status === 400);
    assert.throws(() => m.update("a", { model: "gpt 6" }), (e) => e.status === 400);
    assert.equal(m.update("a", { model: "gpt-9-new" }).model, "gpt-9-new");
    assert.equal(m.update("b", { model: "claude-haiku-5-5" }).model, "claude-haiku-5-5");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("buildSpawnArgs passes every session mode", () => {
  assert.ok(SESSION_MODES.includes("auto"));
  for (const mode of SESSION_MODES) {
    const a = buildSpawnArgs({ mode });
    assert.equal(a[a.indexOf("--permission-mode") + 1], mode);
  }
});

test("an npm .cmd shim on Windows resolves to the script it runs, for PATH installs and CANOPY_ overrides", { skip: process.platform !== "win32" }, () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "aw-shim-"));
  try {
    const js = path.join(root, "node_modules", "@anthropic-ai", "claude-code", "cli.js");
    fs.mkdirSync(path.dirname(js), { recursive: true });
    fs.writeFileSync(js, "");
    const shim = (name) => {
      const file = path.join(root, `${name}.cmd`);
      fs.writeFileSync(file, String.raw`@ECHO off
IF EXIST "%dp0%\node.exe" (
  SET "_prog=%dp0%\node.exe"
)
"%_prog%"  "%dp0%\node_modules\@anthropic-ai\claude-code\cli.js" %*
`);
      return file;
    };
    shim("claude");
    assert.deepEqual(cliCommand("claude", { win: true, env: { PATH: `C:/nowhere;${root}` } }), [process.execPath, path.win32.join(root, "node_modules/@anthropic-ai/claude-code/cli.js")]);
    const odd = path.join(root, "odd.cmd");
    fs.writeFileSync(odd, "@echo off\r\nsomething.bat %*\r\n");
    assert.deepEqual(cliCommand("codex", { win: true, env: { CANOPY_CODEX: odd } }), [odd], "an unreadable shim stays a .cmd for runCommand");
    assert.deepEqual(cliCommand("codex", { win: true, env: { CANOPY_CODEX: shim("mine") } })[0], process.execPath);
    assert.deepEqual(cliCommand("claude", { win: true, env: { PATH: "C:/nowhere" } }), ["claude"]);
    assert.deepEqual(cliCommand("claude", { win: false, env: { PATH: root } }), ["claude"]);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("buildSpawnArgs adds effort and fast mode", () => {
  const a = buildSpawnArgs({ effort: "max", fast: true });
  assert.equal(a[a.indexOf("--effort") + 1], "max");
  assert.equal(a[a.indexOf("--settings") + 1], '{"fastMode":true}');
  assert.equal(buildSpawnArgs({}).includes("--effort"), false);
});

test("buildSpawnArgs and buildCodexArgs pass attachment dirs", () => {
  const dir = process.platform === "win32" ? "C:\\CanopyData\\attachments\\chat-id" : "/var/canopy/attachments/chat-id";
  const claude = buildSpawnArgs({ resume: "sess", addDirs: [dir] });
  const i = claude.indexOf("--add-dir");
  assert.ok(i >= 0);
  assert.equal(claude[i + 1], dir);
  assert.ok(claude.includes("--resume"));
  const codex = buildCodexArgs({ model: "gpt-6-luna", cwd: "/w", addDirs: [dir] });
  const j = codex.indexOf("--add-dir");
  assert.ok(j >= 0);
  assert.equal(codex[j + 1], dir);
  // codex exec resume has no --add-dir; the dir goes in as a writable_roots override.
  const resumed = buildCodexArgs({ model: "gpt-6-luna", cwd: "/w", resume: "T1", addDirs: [dir], config: {} });
  assert.ok(!resumed.includes("--add-dir"));
  assert.ok(resumed.includes(`sandbox_workspace_write.writable_roots=${JSON.stringify([dir])}`));
});

test("claude init passes skills and slash commands through", async () => {
  const { parseLine } = await import("./claudeAdapter.mjs");
  const [ev] = parseLine(JSON.stringify({ type: "system", subtype: "init", session_id: "s1", model: "m", skills: ["ceops-foreman"], slash_commands: ["compact"] }));
  assert.deepEqual([ev.skills, ev.slashCommands], [["ceops-foreman"], ["compact"]]);
  const [bare] = parseLine(JSON.stringify({ type: "system", subtype: "init", session_id: "s1" }));
  assert.deepEqual([bare.skills, bare.slashCommands], [[], []]);
});
