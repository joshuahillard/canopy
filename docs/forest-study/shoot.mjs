// Run inside WSL from ~/canopy-browser: node shoot.mjs <outDir>. Needs the repo served on localhost:${process.env.STUDY_PORT ?? 8807}.
import { chromium } from "playwright";
const out = process.argv[2];
const b = await chromium.launch();
for (const v of ["a", "b"]) for (const [w, h, sheet] of [[1712, 1000, 0], [2560, 1440, 0], [1712, 1000, 1]]) {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1, colorScheme: "dark" });
  await p.goto(`http://localhost:${process.env.STUDY_PORT ?? 8807}/docs/forest-study/variant-${v}.html${sheet ? "#sheet" : ""}`, { waitUntil: "networkidle" });
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: `${out}/variant-${v}-${w}x${h}${sheet ? "-sheet" : ""}.png` });
  const r = await p.evaluate(() => {
    const els = [...document.querySelectorAll("body *")].filter((e) => e.offsetParent !== null && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
    const info = els.map((e) => { const s = getComputedStyle(e); return { t: e.textContent.trim().slice(0, 24), fs: parseFloat(s.fontSize), c: s.color, cls: e.className, ff: s.fontFamily.split(",")[0] }; });
    const lum = (c) => c.match(/\d+/g).slice(0, 3).map(Number).reduce((a, b) => a + b, 0);
    const prim = info.filter((x) => /t-title|t-page|t-body/.test(x.cls)).sort((a, b) => lum(a.c) - lum(b.c));
    return { minFs: Math.min(...info.map((x) => x.fs)), under: info.filter((x) => x.fs < 11.5).length, dimPrimary: prim[0]?.c, fonts: [...new Set(info.map((x) => x.ff))], plex: document.fonts.check('14px "IBM Plex Sans"'), n: info.length };
  });
  console.log(v, w, sheet, JSON.stringify(r));
  await p.close();
}
await b.close();
