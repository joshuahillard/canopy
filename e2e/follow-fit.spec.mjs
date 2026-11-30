// Follow workers graph fit and readability at Josh's two sizes (rule C-8).
// Contract: [data-follow-viewport][data-fits], [data-follow-camera] (CSS transform matrix), nodes [data-agent-id].
// Run (headless, WSL): web/node_modules/.bin/playwright test e2e/follow-fit.spec.mjs --config playwright.config.mjs --project default
// Screenshots: FOLLOW_SHOTS=<dir> [FOLLOW_VARIANT=zoom|fixed|final] writes <variant>-<chat>-<w>x<h>.png
import { test, expect as baseExpect } from '../web/node_modules/@playwright/test/index.mjs';
const expect = baseExpect.configure({ timeout: 10_000 });
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/server.mjs';

const HOST = 'TEST-PC';
const SIZES = [[1712, 1000], [2560, 1440]];
const VARIANT = process.env.FOLLOW_VARIANT || 'final';
const SHOTS = process.env.FOLLOW_SHOTS;
let dir, server, base;
test.describe.configure({ mode: 'serial', retries: 0, timeout: 120_000 });
test.setTimeout(120_000);
test.use({ colorScheme: 'dark', deviceScaleFactor: 1 });

const hook = (event, body) => fetch(`${base}/hooks/${event}`, {
  method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': HOST }, body: JSON.stringify(body),
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const key = (sid) => `${HOST}:${sid}`;
const FILE = { file_path: 'C:/work/app/Flow.tsx' };

/** Dispatches `id` from `parent` (null = main). Working agents keep an open Edit; others read once and stop. */
const spawn = async (base0, parent, id, working) => {
  const p = parent ? { agent_id: parent, agent_type: 'general' } : {};
  const prompt = `Reason: follow-fit ${id}\nWork on ${id}.`;
  await hook('PreToolUse', { ...base0, ...p, tool_name: 'Agent', tool_use_id: `tu-${id}`, tool_input: { prompt, description: id, subagent_type: 'general' } });
  await hook('SubagentStart', { ...base0, agent_id: id, agent_type: 'general' });
  const me = { agent_id: id, agent_type: 'general' };
  if (working) {
    await hook('PreToolUse', { ...base0, ...me, tool_name: 'Edit', tool_input: { ...FILE, old_string: 'a', new_string: 'b' }, tool_use_id: `tu-edit-${id}` });
  } else {
    await hook('PreToolUse', { ...base0, ...me, tool_name: 'Read', tool_input: FILE, tool_use_id: `tu-read-${id}` });
    await hook('PostToolUse', { ...base0, ...me, tool_name: 'Read', tool_input: FILE, tool_use_id: `tu-read-${id}`, tool_response: { stdout: 'ok', stderr: '' } });
    await hook('SubagentStop', { ...base0, ...me, last_assistant_message: `${id} done.` });
    await hook('PostToolUse', { ...base0, ...p, tool_name: 'Agent', tool_use_id: `tu-${id}`, tool_input: { prompt }, tool_response: { content: [{ type: 'text', text: `${id} done.` }] } });
  }
  await wait(3);
};

test.beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-e2e-follow-fit-'));
  server = createServer({ dataDir: path.join(dir, 'events'), sessionsDir: path.join(dir, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;

  const s = { session_id: 'fit-small', cwd: 'C:/work/small' };
  await hook('UserPromptSubmit', { ...s, prompt: 'Small crew' });
  await spawn(s, null, 'sm1', true);
  await spawn(s, null, 'sm2', true);
  await spawn(s, null, 'sm3', false);

  // 4 workers + 8 crews + 13 sub-crews = 25 agents across 4 depths; 6 still working.
  const l = { session_id: 'fit-large', cwd: 'C:/work/large' };
  await hook('UserPromptSubmit', { ...l, prompt: 'Large crew' });
  const working = new Set(['w1', 'w3', 'c2', 'c5', 's4', 's11']);
  const subsPerCrew = [2, 2, 2, 2, 2, 2, 1, 0];
  let sub = 0;
  for (let w = 1; w <= 4; w++) {
    await spawn(l, null, `w${w}`, working.has(`w${w}`));
    for (let c = 0; c < 2; c++) {
      const idx = (w - 1) * 2 + c;
      const cid = `c${idx + 1}`;
      await spawn(l, `w${w}`, cid, working.has(cid));
      for (let k = 0; k < subsPerCrew[idx]; k++) {
        sub++;
        await spawn(l, cid, `s${sub}`, working.has(`s${sub}`));
      }
    }
  }

  // 10 workers with 6 crews each = 70 agents: too tall to fit at the readable floor, so the camera pans.
  const h = { session_id: 'fit-huge', cwd: 'C:/work/huge' };
  await hook('UserPromptSubmit', { ...h, prompt: 'Huge crew' });
  for (let w = 1; w <= 10; w++) {
    await spawn(h, null, `hw${w}`, w === 2 || w === 9);
    for (let c = 1; c <= 6; c++) await spawn(h, `hw${w}`, `hw${w}c${c}`, (w === 2 && c === 3) || (w === 9 && c === 5));
  }
  await server.flush();
});

test.afterAll(async () => {
  await server.flush();
  server.closeClients();
  const closed = new Promise((r) => server.close(r));
  server.closeAllConnections();
  await closed;
  fs.rmSync(dir, { recursive: true, force: true });
});

const open = async (page, sid, settings = {}) => {
  await page.addInitScript((extra) => {
    localStorage.setItem('canopy.settings', JSON.stringify({ theme: 'dark', followWorkers: true, ...extra }));
  }, settings);
  await page.goto(`${base}/?chat=${encodeURIComponent(key(sid))}`);
  await expect(page.locator('section[aria-label="Canopy"]')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-follow-viewport]')).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => page.locator('[data-follow-viewport] [data-agent-id]').count(), { timeout: 45_000 }).toBeGreaterThan(0);
};

const viewport = (page) => page.locator('[data-follow-viewport]');
const scaleOf = (page) => page.evaluate(() => new DOMMatrixReadOnly(getComputedStyle(document.querySelector('[data-follow-camera]')).transform).a);
const transformOf = (page) => page.evaluate(() => getComputedStyle(document.querySelector('[data-follow-camera]')).transform);
const shot = async (page, chat, w, h) => {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${VARIANT}-${chat}-${w}x${h}.png`), fullPage: true });
};

const coverage = (page) => page.evaluate(() => {
  const v = document.querySelector('[data-follow-viewport]').getBoundingClientRect();
  const rs = [...document.querySelectorAll('[data-follow-viewport] [data-agent-id]')].map((n) => n.getBoundingClientRect()).filter((r) => r.width > 0);
  if (!rs.length) return { n: 0 };
  const l = Math.min(...rs.map((r) => r.left)), r = Math.max(...rs.map((x) => x.right));
  const t = Math.min(...rs.map((x) => x.top)), b = Math.max(...rs.map((x) => x.bottom));
  return { n: rs.length, w: (r - l) / v.width, h: (b - t) / v.height };
});

const expectFilled = async (page) => {
  const c = await coverage(page);
  expect(c.n, 'nodes rendered').toBeGreaterThan(0);
  expect(c.w, 'width coverage').toBeGreaterThanOrEqual(0.6);
  expect(c.h, 'height coverage').toBeGreaterThanOrEqual(0.6);
  expect(Math.max(c.w, c.h), 'one axis within 3% of the viewport').toBeGreaterThanOrEqual(0.97);
  expect(c.w, 'not overflowing').toBeLessThanOrEqual(1.01);
  expect(c.h, 'not overflowing').toBeLessThanOrEqual(1.01);
};

for (const [w, h] of SIZES) {
  test.describe(`${w}x${h}`, () => {
    test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: w, height: h }); });

    test('SMALL fits, fills, reads, shows steps', async ({ page }) => {
      await open(page, 'fit-small');
      await expect.poll(async () => viewport(page).getAttribute('data-fits'), { timeout: 45_000 }).toBe('true');
      await expectFilled(page);
      const scale = await scaleOf(page);
      const small = await page.evaluate((sc) => {
        const bad = [];
        for (const n of document.querySelectorAll('[data-follow-viewport] [data-agent-id]')) {
          for (const el of n.querySelectorAll('*')) {
            if (![...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) continue;
            const px = parseFloat(getComputedStyle(el).fontSize) * sc;
            if (px < 11.5) bad.push(`${el.textContent.trim().slice(0, 30)} ${px.toFixed(1)}px`);
          }
        }
        return bad;
      }, scale);
      expect(small, 'text under 11.5 px on screen').toEqual([]);
      for (const id of ['sm1', 'sm2']) {
        await expect(page.locator(`[data-agent-id="${id}"]`).first()).toContainText('Flow.tsx');
      }
      await shot(page, 'small', w, h);
    });

    test('SMALL stays inside the window at text size large', async ({ page }) => {
      await open(page, 'fit-small', { textSize: 'large' });
      await expect.poll(async () => page.evaluate(() => document.querySelector('[data-follow-viewport]').getBoundingClientRect().right), { timeout: 45_000 }).toBeLessThanOrEqual(w + 1);
    });

    test('LARGE fits with tight gaps, no pan, readable at 2560', async ({ page }) => {
      await open(page, 'fit-large');
      if (w === 2560) await expect(viewport(page)).toHaveAttribute('data-fits', 'true');
      if ((await viewport(page).getAttribute('data-fits')) === 'true') {
        await expectFilled(page);
        const before = await transformOf(page);
        await page.waitForTimeout(1500);
        expect(await transformOf(page), 'no pan when the graph fits').toBe(before);
      }
      if (w === 2560) {
        const scale = await scaleOf(page);
        const name = await page.evaluate(() => {
          const el = [...document.querySelectorAll('[data-agent-id="w1"] *')].find((e) => [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim() === 'w1'));
          return el ? parseFloat(getComputedStyle(el).fontSize) : 0;
        });
        expect(name * scale, 'node name rendered px at 2560').toBeGreaterThanOrEqual(14);
      }
      await shot(page, 'large', w, h);
    });

    test('HUGE overflows, follows work, pauses on wheel, reduced motion', async ({ page }) => {
      await open(page, 'fit-huge');
      await expect(viewport(page)).toHaveAttribute('data-fits', 'false');
      await page.waitForTimeout(2000);
      const inside = await page.evaluate(() => {
        const v = document.querySelector('[data-follow-viewport]').getBoundingClientRect();
        return [...document.querySelectorAll('[data-follow-viewport] [data-agent-id]')].filter((n) => {
          if (!/Flow\.tsx/.test(n.textContent)) return false;
          const r = n.getBoundingClientRect();
          return r.left >= v.left && r.right <= v.right && r.top >= v.top && r.bottom <= v.bottom;
        }).length;
      });
      await shot(page, 'huge', w, h);
      expect(inside, 'working nodes fully inside the viewport').toBeGreaterThanOrEqual(1);
      const geo = await page.evaluate(() => {
        const v = document.querySelector('[data-follow-viewport]').getBoundingClientRect();
        const sc = new DOMMatrixReadOnly(getComputedStyle(document.querySelector('[data-follow-camera]')).transform).a;
        // The card (button) is what moves when the main session is pinned on screen.
        const cards = [...document.querySelectorAll('[data-follow-viewport] [data-agent-id]')].map((n) => n.querySelector('button'));
        const rects = cards.map((c) => c.getBoundingClientRect());
        const main = rects.reduce((a, b) => (b.left < a.left ? b : a));
        const named = [...cards[0].querySelectorAll('*')].find((e) => [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()));
        return { mainInside: main.left >= v.left && main.right <= v.right && main.top >= v.top && main.bottom <= v.bottom,
          namePx: parseFloat(getComputedStyle(named).fontSize) * sc };
      });
      expect(geo.mainInside, 'main session fully inside the viewport').toBe(true);
      expect(geo.namePx, 'node name rendered px when panning').toBeGreaterThanOrEqual(11.5);
      expect(geo.namePx, 'node name rendered px when panning').toBeLessThanOrEqual(14);

      // The auto-pan spring may still be moving after the fixed wait; take `before` only once the camera is still.
      let prev = '';
      await expect.poll(async () => {
        const cur = await transformOf(page);
        const still = cur === prev;
        prev = cur;
        await page.waitForTimeout(350);
        return still;
      }, { timeout: 15_000, message: 'camera settles before the wheel' }).toBe(true);
      const before = await transformOf(page);
      const box = await viewport(page).boundingBox();
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      // Scroll toward the side with room: at the top edge an upward wheel cannot move the camera.
      const atTop = Number(before.slice(7, -1).split(',')[5]) >= 0;
      const wheelAt = Date.now();
      await page.mouse.wheel(0, atTop ? 300 : -300);
      await expect.poll(() => transformOf(page), { timeout: 2500, message: 'wheel changes the camera' }).not.toBe(before);
      // The wheel sets the camera directly, so the first changed transform is the resting one. It must hold through the pause window.
      const after = await transformOf(page);
      expect(after, 'wheel moved the camera away from auto-pan').not.toBe(before);
      let samples = 0;
      while (Date.now() - wheelAt < 3500) {
        expect(await transformOf(page), 'camera stays put while paused').toBe(after);
        samples++;
        await page.waitForTimeout(250);
      }
      expect(samples, 'observed the pause window').toBeGreaterThan(0);
      // After the 5 s pause, auto-pan eases back to the working agents.
      await expect.poll(() => transformOf(page), { timeout: 8000, message: 'auto-pan resumes' }).toBe(before);

      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.reload();
      await expect(viewport(page)).toBeVisible({ timeout: 20_000 });
      await expect(viewport(page)).toHaveAttribute('data-fits', 'false');
    });
  });
}

test('SMALL refits when the window grows', async ({ page }) => {
  await page.setViewportSize({ width: 1712, height: 1000 });
  await open(page, 'fit-small');
  await expectFilled(page);
  await page.setViewportSize({ width: 2560, height: 1440 });
  await expect(viewport(page)).toHaveAttribute('data-fits', 'true');
  // The refit animates; wait for it to settle instead of a fixed sleep.
  await expect(() => expectFilled(page)).toPass({ timeout: 10_000 });
});

