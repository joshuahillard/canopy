// The team server web UI: sign-in, a chat in a pod, and the admin-only audit page. Run from the repo root after
// `cd web && npm run build`: web/node_modules/.bin/playwright test e2e/team.spec.mjs
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
import { startTeamHarness } from './teamHarness.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });

let h;
test.use({ viewport: { width: 1712, height: 1000 } });
test.beforeAll(async () => { h = await startTeamHarness({ delayMs: 20 }); });
test.afterAll(async () => { await h?.close(); });

test('an admin starts a chat on a repo and sees it in the audit log', async ({ page }) => {
  h.user = 'alice';
  await page.goto(h.base);
  await page.getByLabel('Repository URL').fill('https://github.com/acme/payments-api');
  await page.getByLabel('First prompt').fill('Fix the login cookie');
  await page.getByLabel('First prompt').press('Enter');
  await expect(page.getByText('Claude · https://github.com/acme/payments-api · Pod running')).toBeVisible();
  await expect(page.getByText('The session cookie was set without Secure. I fixed it and the auth tests pass.', { exact: true })).toBeVisible();
  await expect(page.getByText('Alice Admin')).toBeVisible();
  await page.getByRole('button', { name: 'Audit' }).click();
  await expect(page.getByText('session.start').first()).toBeVisible();
});

test('a member gets no audit button and the audit page says admins only', async ({ page }) => {
  h.user = 'bob';
  await page.goto(h.base);
  await expect(page.getByLabel('First prompt')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Audit' })).toHaveCount(0);
  await page.goto(`${h.base}/?view=audit`);
  await expect(page.getByText('Only admins can read the audit log.')).toBeVisible();
});
