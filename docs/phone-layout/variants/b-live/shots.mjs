// Pictures and a screen recording of the live Variant B at the iPhone 16 Pro Max size, headless in WSL.
// Run: wsl.exe -e bash -lc 'node /mnt/c/Users/joshb/Developer/worktrees/canopy/feat-phone-access/docs/phone-layout/variants/b-live/shots.mjs'
import { chromium } from '/home/josh/canopy-browser/node_modules/playwright/index.mjs';
import fs from 'node:fs';
const DIR = '/mnt/c/Users/joshb/Developer/worktrees/canopy/feat-phone-access/docs/phone-layout/variants/b-live';
const URL = `file://${DIR}/index.html`;
const view = { viewport: { width: 440, height: 956 }, deviceScaleFactor: 1, colorScheme: 'dark', isMobile: true, hasTouch: true };
const small = (p) => p.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.offsetParent !== null && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 11.5).map((e) => e.className + ':' + e.textContent.trim().slice(0, 20)));
const b = await chromium.launch();
for (const [name, state] of [['01-home', ''], ['02-stack-open', 'open'], ['03-allowed', 'said'], ['04-chat', 'chat'], ['05-agents-sheet', 'sheet'], ['06-menu', 'menu']]) {
  const p = await (await b.newContext(view)).newPage();
  await p.goto(`${URL}${state ? `?state=${state}` : ''}`);
  await p.waitForTimeout(state === 'chat' || state === 'sheet' ? 3200 : 900);
  console.log(name, 'small text:', JSON.stringify(await small(p)));
  await p.screenshot({ path: `${DIR}/${name}.png` });
  await p.close();
}
// The recording: fan out the stack, swipe one card to allow, open a chat, pull up the agents, swipe back.
const ctx = await b.newContext({ ...view, recordVideo: { dir: `${DIR}/video-tmp`, size: { width: 440, height: 956 } } });
const p = await ctx.newPage();
await p.goto(URL);
await p.waitForTimeout(1500);
await p.click('#stack .card');
await p.waitForTimeout(900);
const box = await p.locator('#stack .card').first().boundingBox();
const drag = async (x0, y0, x1, y1, steps = 18) => { await p.mouse.move(x0, y0); await p.mouse.down(); for (let i = 1; i <= steps; i++) { await p.mouse.move(x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps); await p.waitForTimeout(16); } await p.mouse.up(); };
await drag(box.x + 60, box.y + 40, box.x + 330, box.y + 46);
await p.waitForTimeout(2200);
await p.click('#working .row');
await p.waitForTimeout(3000);
await p.click('#chat [data-open-sheet]');
await p.waitForTimeout(1300);
await p.mouse.click(220, 120);
await p.waitForTimeout(700);
await drag(8, 500, 360, 500, 22);
await p.waitForTimeout(1200);
await p.click('#menu-btn');
await p.waitForTimeout(1400);
await ctx.close();
const tmp = `${DIR}/video-tmp`;
const vid = fs.readdirSync(tmp).find((f) => f.endsWith('.webm'));
fs.renameSync(`${tmp}/${vid}`, `${DIR}/walkthrough.webm`);
fs.rmSync(tmp, { recursive: true, force: true });
await b.close();
console.log('done');
