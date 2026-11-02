import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createEngines, normalize, probeArgs } from "./engines.mjs";

test("normalize keeps Cursor to Composer and Grok, fills Claude, wraps single models", () => {
  const n = normalize({
    claude: { version: "2.1.316 (Claude Code)" },
    codex: { version: "codex-cli 0.166.0", models: { id: "gpt-6.1-sol", label: "GPT-6.1-Sol", blurb: "Workhorse" } },
    cursor: { version: "x", models: [{ id: "composer-2.5", label: "Composer 2.5" }, { id: "claude-opus-5-thinking-high", label: "Claude" }, { id: "gpt-5.2", label: "GPT" }, { id: "cursor-grok-4.5-high", label: "Grok 4.5" }] },
  });
  assert.equal(n.claude.models.length, 4);
  assert.deepEqual(n.codex.models, [{ id: "gpt-6.1-sol", label: "GPT-6.1-Sol", blurb: "Workhorse" }]);
  assert.deepEqual(n.cursor.models.map((m) => m.id), ["composer-2.5", "cursor-grok-4.5-high"]);
});

test("probe runs locally on this PC and over ssh for the other", () => {
  assert.equal(probeArgs({ name: "MAIN-PC", ssh: "joshb@main-pc" }, "MAIN-PC")[0], "powershell");
  assert.deepEqual(probeArgs({ name: "STREAM-PC", ssh: "josh@stream-pc" }, "MAIN-PC").slice(0, 1), ["ssh"]);
});

test("a failed PC keeps its last known engines and reports the error", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "engines-"));
  const file = path.join(dir, "engines.json");
  let fail = false;
  const e = createEngines({ file, hosts: [{ name: "A" }], probe: async () => { if (fail) throw new Error("ssh down"); return JSON.stringify({ grok: { version: "1", models: [{ id: "grok-4.7", label: "grok-4.7" }] } }); } });
  await e.refresh();
  fail = true;
  const d = await e.refresh();
  assert.equal(d.hosts.A.ok, false);
  assert.equal(d.hosts.A.error, "ssh down");
  assert.equal(d.hosts.A.engines.grok.models[0].id, "grok-4.7");
  fs.rmSync(dir, { recursive: true, force: true });
});
