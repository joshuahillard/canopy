import { test } from "node:test";
import assert from "node:assert/strict";
import { completedStep } from "./turnEnd.mjs";

const use = (id, name, input) => ({ type: "tool_use", id, name, input });
const res = (toolUseId, content = "", isError = false) => ({ type: "tool_result", toolUseId, content, isError });

test("a TodoWrite with more completed items than before qualifies", () => {
  const todos = [{ content: "a", status: "completed" }, { content: "b", status: "pending" }];
  assert.deepEqual(completedStep([use("1", "TodoWrite", { todos })], 0), { reason: "Step completed", done: 1 });
  assert.equal(completedStep([use("1", "TodoWrite", { todos })], 1).reason, null);
});

test("a successful git commit qualifies, a failed or empty one does not", () => {
  const cmd = use("1", "Bash", { command: 'git add . && git commit -m "CEPM-1 fix"' });
  assert.equal(completedStep([cmd, res("1", "[main abc] CEPM-1 fix")]).reason, "Commit made");
  assert.equal(completedStep([cmd, res("1", "boom", true)]).reason, null);
  assert.equal(completedStep([cmd, res("1", "nothing to commit, working tree clean")]).reason, null);
  assert.equal(completedStep([use("2", "Bash", { command: "git log --oneline" }), res("2", "x")]).reason, null);
});

test("a write under 20 Outputs qualifies", () => {
  assert.equal(completedStep([use("1", "Write", { file_path: "/v/20 Outputs/Projects/x/plan.md" }), res("1", "ok")]).reason, "Output file written");
  assert.equal(completedStep([use("1", "Edit", { file_path: "C:\\v\\20 Outputs\\x.md" }), res("1", "ok")]).reason, "Output file written");
  assert.equal(completedStep([use("1", "Write", { file_path: "/v/src/x.md" }), res("1", "ok")]).reason, null);
  assert.equal(completedStep([use("1", "Write", { file_path: "/v/20 Outputs/x.md" }), res("1", "no", true)]).reason, null);
});

test("an empty turn does not qualify", () => {
  assert.deepEqual(completedStep([], 2), { reason: null, done: 2 });
});
