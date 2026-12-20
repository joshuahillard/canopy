import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createLinearDrafts, chatMessages } from "./linearDrafts.mjs";

const ISSUE = { id: "iss-1", identifier: "CEPM-1", title: "Fix the thing", url: "https://linear.test/CEPM-1" };
const commit = [{ type: "tool_use", id: "t", name: "Bash", input: { command: "git commit -m x" } }, { type: "tool_result", toolUseId: "t", content: "[main 1] x", isError: false }];

function setup({ linear = ISSUE, device, hold } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ld-"));
  const calls = [];
  let n = 0;
  const transcript = [{ type: "user", text: "ship it" }, { type: "assistant_text", messageId: "m1", text: "Done." }];
  const sessions = { get: () => ({ session: { linearIssue: linear, device }, transcript }) };
  const action = async (c, name, body, dev) => {
    calls.push({ name, body, dev });
    if (name === "comment" && hold) await hold;
    if (name === "draft") return { body: `Status 12/19.\n\nDone:\n- v${++n}`, basis: "fake" };
    return { url: "https://linear.test/c/1" };
  };
  const file = path.join(dir, "d.json");
  const make = () => createLinearDrafts({ file, sessions, action, newId: () => `d${calls.length}` });
  return { make, calls, file, dir };
}

test("a qualifying turn queues one pending draft with the issue and reason, and never posts", async () => {
  const t = setup(); const d = t.make();
  const got = await d.turnEnd({ sessionId: "s1", events: commit });
  assert.equal(got.issueKey, "CEPM-1");
  assert.equal(got.reason, "Commit made");
  assert.equal(got.status, "pending");
  assert.match(got.body, /Done:/);
  assert.deepEqual(t.calls.map((c) => c.name), ["draft"]);
  assert.deepEqual(t.calls[0].body.messages, [{ mine: true, text: "ship it" }, { mine: false, text: "Done." }]);
  assert.equal(d.list().length, 1);
  assert.equal(d.inboxItems()[0].kind, "draft");
});

test("a turn with no step, or a chat with no linked issue, queues nothing", async () => {
  const t = setup(); const d = t.make();
  assert.equal(await d.turnEnd({ sessionId: "s1", events: [] }), null);
  const u = setup({ linear: null }); 
  assert.equal(await u.make().turnEnd({ sessionId: "s1", events: commit }), null);
  assert.equal(u.calls.length, 0);
});

test("a newer turn replaces the body unless Josh edited it", async () => {
  const t = setup(); const d = t.make();
  const first = await d.turnEnd({ sessionId: "s1", events: commit });
  await d.turnEnd({ sessionId: "s1", events: commit });
  assert.equal(d.list().length, 1);
  assert.match(d.list()[0].body, /v2/);
  d.edit(first.id, "My words");
  await d.turnEnd({ sessionId: "s1", events: commit });
  assert.equal(d.list().length, 1);
  assert.equal(d.list()[0].body, "My words");
});

test("drop and post close the draft; post calls the comment action with confirm and returns the url", async () => {
  const t = setup(); const d = t.make();
  const a = await d.turnEnd({ sessionId: "s1", events: commit });
  const r = await d.post(a.id);
  assert.equal(r.url, "https://linear.test/c/1");
  assert.deepEqual(t.calls.at(-1), { name: "comment", body: { issueId: "iss-1", body: a.body, confirm: true }, dev: "local" });
  await assert.rejects(() => d.post(a.id), /already posted/);
  assert.equal(d.list().length, 0);
  const b = await d.turnEnd({ sessionId: "s1", events: commit });
  d.drop(b.id);
  assert.equal(d.list().length, 0);
  assert.equal(t.calls.filter((c) => c.name === "comment").length, 1);
});

test("drafts survive a restart", async () => {
  const t = setup();
  await t.make().turnEnd({ sessionId: "s1", events: commit });
  assert.equal(t.make().list().length, 1);
});

test("chatMessages joins one reply's text blocks", () => {
  assert.deepEqual(chatMessages([{ type: "assistant_text", messageId: "a", text: "x" }, { type: "assistant_text", messageId: "a", text: "y" }]), [{ mine: false, text: "x\ny" }]);
});

test("a draft cannot change while it posts, and both calls use the chat's device", async () => {
  let release; const hold = new Promise((r) => { release = r; });
  const t = setup({ device: "MAIN-PC", hold }); const d = t.make();
  const got = await d.turnEnd({ sessionId: "s1", events: commit });
  const posting = d.post(got.id);
  assert.throws(() => d.edit(got.id, "other"), /already posting/);
  assert.throws(() => d.drop(got.id), /already posting/);
  release();
  assert.equal((await posting).body, got.body);
  assert.deepEqual(t.calls.map((c) => c.dev), ["MAIN-PC", "MAIN-PC"]);
});
