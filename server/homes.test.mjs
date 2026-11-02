import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { claudeProjects, claudeJsonPath, codexSessions } from "./homes.mjs";
import { detectHooks } from "./setup.mjs";

test("CLAUDE_CONFIG_DIR and CODEX_HOME redirect every home lookup", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-homes-"));
  const saved = { ...process.env };
  try {
    delete process.env.CLAUDE_PROJECTS; delete process.env.CODEX_SESSIONS;
    process.env.CLAUDE_CONFIG_DIR = path.join(dir, "claude");
    process.env.CODEX_HOME = path.join(dir, "codex");
    const proj = path.join(dir, "claude", "projects", "p");
    fs.mkdirSync(proj, { recursive: true });
    fs.writeFileSync(path.join(proj, "s.jsonl"), "{}\n");
    assert.equal(claudeProjects(), path.join(dir, "claude", "projects"));
    assert.ok(fs.existsSync(path.join(claudeProjects(), "p", "s.jsonl")));
    assert.equal(claudeJsonPath(), path.join(dir, "claude", ".claude.json"));
    assert.equal(codexSessions(), path.join(dir, "codex", "sessions"));
    assert.equal(detectHooks().settingsPath, path.join(dir, "claude", "settings.json"));
    process.env.CLAUDE_PROJECTS = path.join(dir, "x");
    assert.equal(claudeProjects(), path.join(dir, "x"));
  } finally {
    process.env = saved;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
