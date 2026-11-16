// Loaded first so a direct `node --test shared/test-env.test.mjs` is isolated too, not only `npm test`.
import "./test-env.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { platform } from "../server/platform.mjs";
import { claudeProjects, codexSessions } from "../server/homes.mjs";
import { createServer } from "../server/server.mjs";
import { configPathFor } from "../server/setup.mjs";

const VARS = ["CANOPY_DATA_ROOT", "CANOPY_USAGE_CACHE", "CANOPY_ACCOUNTS", "CANOPY_MONOCODE_DB", "CANOPY_MONOCODE_DIR",
  "CANOPY_SECRETS_DIR", "CLAUDE_PROJECTS", "CODEX_SESSIONS", "CLAUDE_CONFIG_DIR", "CODEX_HOME", "OBSIDIAN_CONFIG"];
const home = process.env.CANOPY_TEST_HOME;
const under = (p) => path.relative(home, p) !== "" && !path.relative(home, p).startsWith("..") && !path.isAbsolute(path.relative(home, p));

test("every real-state root points into the scratch home", () => {
  assert.ok(path.basename(home).startsWith("canopy-test-"));
  // The system temp folder moves into the scratch home, so sibling files of a test dataDir stay per process.
  assert.ok(under(os.tmpdir()));
  for (const v of VARS) assert.ok(under(process.env[v]), `${v}=${process.env[v]}`);
  assert.notEqual(claudeProjects(), path.join(os.homedir(), ".claude", "projects"));
  assert.ok(under(claudeProjects()) && under(codexSessions()) && under(platform.dataRoot));
  assert.ok(under(platform.monocodeDb()) && under(platform.obsidianConfig()));
});

test("each dataDir keeps its own canopy.json, so tests never share config", () => {
  assert.equal(process.env.CANOPY_CONFIG, undefined);
  assert.notEqual(configPathFor(path.join(home, "a", "events")), configPathFor(path.join(home, "b", "events")));
  assert.ok(under(configPathFor(platform.dataPath("events"))));
});

test("createServer with scratch dataDir resolves scratch roots and closes cleanly", async () => {
  const server = createServer({ dataDir: platform.dataPath("events") });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  server.closeClients(); server.closeAllConnections();
  await new Promise((r) => server.close(r));
});
