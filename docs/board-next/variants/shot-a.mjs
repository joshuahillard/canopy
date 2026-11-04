import { chromium } from 'playwright';
const b = await chromium.launch({ args: ["--allow-file-access-from-files"] });
for (const [w, h] of [[1712, 1000], [2560, 1440]]) {
  const p = await (await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, colorScheme: 'dark' })).newPage();
  await p.goto('file:///mnt/c/Users/joshb/Documents/Personal/canopy-lanes/board-next/docs/board-next/variants/a/index.html');
  await p.waitForTimeout(500);
  const bad = await p.evaluate(() => [...document.querySelectorAll('body *')].filter(e => e.childNodes.length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 11.5).map(e => e.className));
  console.log(w, 'small text:', bad);
  await p.screenshot({ path: `/mnt/c/Users/joshb/Documents/Personal/canopy-lanes/board-next/docs/board-next/variants/a-${w}x${h}.png` });
}
await b.close();
