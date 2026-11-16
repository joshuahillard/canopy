// Tests run inside Canopy inherit its CANOPY_* paths, which point at real config and data.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

for (const k of Object.keys(process.env)) if (/^(CANOPY|AGENT_WATCH)_/.test(k)) delete process.env[k];

// Every env-overridable real-state root points into one scratch home, so a test that sets no
// override of its own never reads user state or scans real transcript folders. CANOPY_CONFIG stays
// unset: each test's config then sits beside its own dataDir (configPathFor), never shared.
const home = fs.mkdtempSync(path.join(os.tmpdir(), "canopy-test-"));
const at = (...p) => path.join(home, ...p);
Object.assign(process.env, {
  CANOPY_TEST_HOME: home,
  CANOPY_DATA_ROOT: at("data"),
  CANOPY_USAGE_CACHE: at("usage-cache.json"),
  CANOPY_ACCOUNTS: at("accounts.json"),
  CANOPY_MONOCODE_DB: at("monocode.db"),
  CANOPY_MONOCODE_DIR: at("monocode"),
  CANOPY_SECRETS_DIR: at("secrets"),
  CLAUDE_PROJECTS: at("claude-projects"),
  CODEX_SESSIONS: at("codex-sessions"),
  CLAUDE_CONFIG_DIR: at("claude"),
  CODEX_HOME: at("codex"),
  OBSIDIAN_CONFIG: at("obsidian.json"),
});
// Code under test writes beside its dataDir (path.join(dataDir, "..")); a per-process temp root keeps
// parallel test files from sharing those sibling files in the system temp folder.
const tmp = at("tmp");
fs.mkdirSync(tmp);
Object.assign(process.env, { TMPDIR: tmp, TEMP: tmp, TMP: tmp });
// A child that is still exiting on Windows can hold the folder; a passing run must not fail on cleanup.
process.on("exit", () => { try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 }); } catch {} });
