// Run inside WSL from ~/canopy-browser: node shoot.mjs <outDir>. Needs the repo served on localhost:8947.
import { chromium } from "playwright";
const out = process.argv[2];
const b = await chromium.launch();
for (const v of ["a", "b"]) for (const [w, h] of [[1712, 1000], [2560, 1440]]) {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1, colorScheme: "dark" });
  await p.goto(`http://localhost:8947/docs/project-page-study/variant-${v}.html`, { waitUntil: "networkidle" });
  await p.screenshot({ path: `${out}/variant-${v}-${w}x${h}.png` });
  const bad = await p.evaluate(() => [...document.querySelectorAll("body *")].filter((e) => e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).map((e) => { const s = getComputedStyle(e); return [e.textContent.trim().slice(0, 20), parseFloat(s.fontSize), s.color]; }).filter((x) => x[1] < 11.5));
  console.log(v, w, "under 11.5px:", JSON.stringify(bad));
  await p.close();
}
await b.close();
