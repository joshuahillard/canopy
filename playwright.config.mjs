// Keeps every e2e server off real data: no real Claude or Codex transcripts, usage cache, accounts or MonoCode database.
// Workers inherit this env from the runner; a spec that sets its own value in beforeAll still wins.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

if (!process.env.CANOPY_E2E_HOME) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-home-'));
  Object.assign(process.env, {
    CANOPY_E2E_HOME: home,
    CLAUDE_PROJECTS: path.join(home, 'claude-projects'),
    CODEX_SESSIONS: path.join(home, 'codex-sessions'),
    CANOPY_USAGE_CACHE: path.join(home, 'usage-cache.json'),
    CANOPY_ACCOUNTS: path.join(home, 'accounts.json'),
    CANOPY_MONOCODE_DB: path.join(home, 'monocode.db'),
  });
}

export default {
  testDir: 'e2e',
  globalTeardown: './e2e/teardown.mjs',
};
