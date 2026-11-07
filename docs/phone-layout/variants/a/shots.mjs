import { chromium } from '/home/josh/canopy-browser/node_modules/playwright/index.mjs';
import { readdirSync } from 'node:fs';
const dir = '/mnt/c/Users/joshb/Developer/worktrees/canopy/feat-phone-access/docs/phone-layout/variants/a';
const files = readdirSync(dir).filter((f) => /^\d\d-.*\.html$/.test(f)).sort();
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 440, height: 956 }, deviceScaleFactor: 1, colorScheme: 'dark' });
let small = 0;
for (const f of files) {
  const page = await ctx.newPage();
  await page.goto(`file://${dir}/${f}`);
  await page.evaluate(() => document.fonts.ready);
  const bad = await page.evaluate(() => {
    const out = [];
    for (const el of document.body.querySelectorAll('*')) {
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (!own) continue;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (cs.display === 'none' || cs.visibility === 'hidden' || r.width === 0) continue;
      if (parseFloat(cs.fontSize) < 11.5) out.push(`${el.tagName}.${el.className} ${cs.fontSize} "${el.textContent.trim().slice(0, 30)}"`);
    }
    return out;
  });
  for (const b of bad) { small++; console.log(`${f}: ${b}`); }
  await page.screenshot({ path: `${dir}/${f.replace('.html', '.png')}` });
  await page.close();
}
await browser.close();
console.log(`shots ${files.length}, small text ${small}`);
