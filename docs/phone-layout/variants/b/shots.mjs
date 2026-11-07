import { chromium } from '/home/josh/canopy-browser/node_modules/playwright/index.mjs';
import { readdirSync } from 'node:fs';
const dir = '/mnt/c/Users/joshb/Developer/worktrees/canopy/feat-phone-access/docs/phone-layout/variants/b';
const files = readdirSync(dir).filter((f) => /^\d\d-.*\.html$/.test(f)).sort();
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 440, height: 956 }, deviceScaleFactor: 1, colorScheme: 'dark' });
for (const f of files) {
  const page = await ctx.newPage();
  await page.goto(`file://${dir}/${f}`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
  const small = await page.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (own && parseFloat(cs.fontSize) < 11.5) out.push(`${el.tagName}.${el.className} ${cs.fontSize} "${el.textContent.trim().slice(0, 30)}"`);
    }
    return out;
  });
  const over = await page.evaluate(() => document.documentElement.scrollWidth > 440);
  await page.screenshot({ path: `${dir}/${f.replace('.html', '.png')}` });
  for (const s of small) console.log('SMALL', f, s);
  if (over) console.log('OVERFLOW-X', f);
  await page.close();
}
await browser.close();
console.log('done', files.length);
