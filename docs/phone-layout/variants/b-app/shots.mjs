// Pictures of every screen, menu and sheet of the phone app prototype at the iPhone 16 Pro Max size, headless in WSL.
// Run: wsl.exe -e bash -lc 'node /mnt/c/Users/joshb/Developer/worktrees/canopy/feat-phone-access/docs/phone-layout/variants/b-app/shots.mjs'
import { chromium } from '/home/josh/canopy-browser/node_modules/playwright/index.mjs';
const DIR = '/mnt/c/Users/joshb/Developer/worktrees/canopy/feat-phone-access/docs/phone-layout/variants/b-app';
const view = { viewport: { width: 440, height: 956 }, deviceScaleFactor: 1, colorScheme: 'dark', isMobile: true, hasTouch: true };
const shots = [
  ['01-home', ''], ['02-goto-menu', 'menu=goto'], ['03-home-filter-menu', 'menu=sort'], ['04-long-press-chat', 'ctx=1'],
  ['05-chat-approval', 'screen=chat'], ['06-chat-actions-menu', 'screen=chat&menu=chat'], ['07-changes', 'screen=changes'],
  ['08-board', 'screen=board'], ['09-inbox', 'screen=inbox'], ['10-automations', 'screen=automations'], ['11-breeze', 'screen=breeze'],
  ['12-usage', 'screen=usage'], ['13-settings', 'screen=settings'], ['14-search', 'screen=search'], ['15-new-chat-sheet', 'sheet=newchat'],
  ['16-working-sheet', 'sheet=working'], ['17-archive', 'screen=archive'], ['18-this-phone', 'screen=phoneaccess'],
];
const b = await chromium.launch();
for (const [name, query] of shots) {
  const p = await (await b.newContext(view)).newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(`file://${DIR}/index.html${query ? '?' + query : ''}`);
  await p.waitForTimeout(1400);
  const small = await p.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.offsetParent !== null && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 11.5).map((e) => e.className + ':' + e.textContent.trim().slice(0, 20)));
  console.log(name, 'small:', JSON.stringify(small), errors.length ? 'ERRORS: ' + errors.join(' | ') : '');
  await p.screenshot({ path: `${DIR}/${name}.png` });
  await p.close();
}
await b.close();
console.log('done');
