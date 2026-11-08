import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { clipJson, endLine, readLines, readLinesSync } from "./eventLog.mjs";

test("a long tool input keeps its keys and only its long strings are cut", () => {
  const input = { file_path: "C:/repo/a.js", old_string: "x".repeat(10_000), new_string: "y".repeat(10_000) };
  const out = clipJson(input, 4096);
  assert.equal(out.file_path, "C:/repo/a.js");
  assert.equal(out._truncated, true);
  assert.ok(out.old_string.startsWith("xxx") && out.old_string.length < 10_000);
  assert.ok(JSON.stringify(out).length <= 4096);
  const agent = clipJson({ subagent_type: "foreman", description: "Fix the bug", prompt: "p".repeat(9000) }, 4096);
  assert.deepEqual([agent.subagent_type, agent.description], ["foreman", "Fix the bug"]);
  assert.equal(clipJson({ a: 1 }, 4096).a, 1, "a small input is returned as it was");
  assert.equal(clipJson("s".repeat(5000), 4096).text.length, 4096, "a long string keeps the old shape");
});

test("endLine ends a torn last line so the next appended record parses", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "aw-eventlog-"));
  try {
    const file = path.join(dir, "day.jsonl");
    fs.writeFileSync(file, '{"a":1}\n{"b":');
    await endLine(file);
    fs.appendFileSync(file, '{"c":3}\n');
    assert.deepEqual(readLinesSync(file), [{ a: 1 }, { c: 3 }]);
    await endLine(file);
    assert.equal(fs.readFileSync(file, "utf8").endsWith('{"c":3}\n'), true, "a clean file is left alone");
    await endLine(path.join(dir, "missing.jsonl"));
    assert.equal(fs.existsSync(path.join(dir, "missing.jsonl")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("readLines and readLinesSync keep only JSON objects", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "evlog-"));
  try {
    const file = path.join(dir, "a.jsonl");
    fs.writeFileSync(file, ["null", "42", "[]", '{"host":"h","event":"Stop"}', '{"host":"h","ev'].join(String.fromCharCode(10)) + String.fromCharCode(10));
    assert.deepEqual(readLinesSync(file), [{ host: "h", event: "Stop" }]);
    assert.deepEqual(await readLines(file), [{ host: "h", event: "Stop" }]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
