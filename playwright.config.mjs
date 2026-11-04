// Layout checks run at the two sizes Josh uses (rule C-8): 1712x1000 and 2560x1440, 1x scale, dark theme.
// From the repo root after `cd web && npm run build`: web/node_modules/.bin/playwright test --config playwright.config.mjs
import { defineConfig } from './web/node_modules/@playwright/test/index.mjs';

const size = (width, height) => ({
  viewport: { width, height }, deviceScaleFactor: 1, colorScheme: 'dark', screenshot: 'only-on-failure',
});

export default defineConfig({
  testDir: './e2e',
  reporter: 'line',
  projects: [
    { name: 'laptop-1712x1000', testMatch: /layout\.spec\.mjs/, use: size(1712, 1000) },
    { name: 'desktop-2560x1440', testMatch: /layout\.spec\.mjs/, use: size(2560, 1440) },
    { name: 'default', testIgnore: /layout\.spec\.mjs/, use: { colorScheme: 'dark' } },
  ],
});
