// Layout checks run at the two sizes Josh uses (rule C-8): 1712x1000 and 2560x1440, 1x scale, dark theme.
// From the repo root after `cd web && npm run build`: web/node_modules/.bin/playwright test --config playwright.config.mjs
// Keeps every e2e server off real data: no real Claude or Codex transcripts, usage cache, accounts or MonoCode database.
// Workers inherit this env from the runner; a spec that sets its own value in beforeAll still wins.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig } from './web/node_modules/@playwright/test/index.mjs';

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

const size = (width, height) => ({
  viewport: { width, height }, deviceScaleFactor: 1, colorScheme: 'dark', screenshot: 'only-on-failure',
});

export default defineConfig({
  testDir: './e2e',
  reporter: 'line',
  // The macOS CI runner fails a different timing-bound spec each run; one retry there, none locally.
  retries: process.env.CI ? 1 : 0,
  globalTeardown: './e2e/teardown.mjs',
  projects: [
    { name: 'laptop-1712x1000', testMatch: /layout\.spec\.mjs/, use: size(1712, 1000) },
    { name: 'desktop-2560x1440', testMatch: /layout\.spec\.mjs/, use: size(2560, 1440) },
    { name: 'default', testIgnore: /layout\.spec\.mjs/, use: { colorScheme: 'dark' } },
  ],
});
