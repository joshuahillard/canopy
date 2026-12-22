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
  await expect(page.getByRole('button', { name: 'Chat actions', exact: true })).toHaveCount(0);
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

test('a viewer can open the app but cannot start a chat', async ({ page }) => {
  h.user = 'vic';
  await page.goto(h.base);
  await page.getByLabel('First prompt').fill('Fix the login cookie');
  await expect(page.getByText('Your role can read chats but not start them.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send' })).toBeDisabled();
});

test('with only Codex enabled a new chat starts on a Codex model', async ({ browser }) => {
  const codexOnly = await startTeamHarness({ delayMs: 20, agents: { claude: { enabled: false }, codex: { enabled: true } } });
  const page = await browser.newPage();
  try {
    await page.goto(codexOnly.base);
    await page.getByLabel('First prompt').fill('Fix the login cookie');
    await page.getByLabel('First prompt').press('Enter');
    await expect(page.getByText(/^Codex · No repository · Pod running/)).toBeVisible();
  } finally { await page.close(); await codexOnly.close(); }
});

test('the phone bar leaves out Inbox and Board', async ({ browser }) => {
  h.user = 'bob';
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.goto(h.base);
    const bar = page.getByRole('navigation', { name: 'Phone' });
    await expect(bar.getByRole('button', { name: 'New chat' })).toBeVisible();
    await expect(bar.getByRole('button', { name: /^(Inbox|Board)/ })).toHaveCount(0);
  } finally { await page.close(); }
});

test('reloading a chat reopens it, and another user chat says not found', async ({ browser }) => {
  h.user = 'alice';
  const page = await browser.newPage();
  try {
    await page.goto(h.base);
    await page.getByLabel('First prompt').fill('Fix the login cookie');
    await page.getByLabel('First prompt').press('Enter');
    await expect(page.getByText(/^Claude · No repository · Pod running/)).toBeVisible();
    const link = page.url();
    await page.reload();
    await expect(page.getByText(/^Claude · No repository · Pod running/)).toBeVisible();
    await expect(page.getByLabel('First prompt')).toHaveCount(0);
    h.user = 'bob';
    await page.context().clearCookies();
    await page.goto(link);
    await expect(page.getByText('Chat not found.')).toBeVisible();
  } finally { await page.close(); }
});

test('mid-turn the stop button ends the chat and the composer is then disabled', async ({ browser }) => {
  const slow = await startTeamHarness({ delayMs: 400 });
  const page = await browser.newPage();
  try {
    await page.goto(slow.base);
    await page.getByLabel('First prompt').fill('Fix the login cookie');
    await page.getByLabel('First prompt').press('Enter');
    await expect(page.getByRole('button', { name: 'Steer' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Queue' })).toHaveCount(0);
    await page.getByRole('button', { name: 'End chat' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'End chat' }).click();
    await expect(page.getByLabel('Message Canopy')).toBeDisabled();
    await expect(page.getByText('This chat has ended.', { exact: false }).first()).toBeVisible();
  } finally { await page.close(); await slow.close(); }
});

test('the stop shortcut asks before ending, and menu keys on a chat row open nothing', async ({ browser }) => {
  const slow = await startTeamHarness({ delayMs: 400 });
  const page = await browser.newPage();
  try {
    await page.goto(slow.base);
    await page.getByLabel('First prompt').fill('Fix the login cookie');
    await page.getByLabel('First prompt').press('Enter');
    await expect(page.getByRole('button', { name: 'End chat' })).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('canopy:command', { detail: { id: 'session.stop' } })));
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('End this chat?')).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByLabel('Message Canopy')).toBeEnabled();
    const row = page.locator('[data-chat]').first();
    await row.focus();
    for (const key of ['ContextMenu', 'Shift+F10', 'ArrowRight']) await row.press(key);
    await expect(page.getByRole('menu')).toHaveCount(0);
  } finally { await page.close(); await slow.close(); }
});
