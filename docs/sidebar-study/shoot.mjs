// Run inside WSL from ~/canopy-browser: node shoot.mjs <outDir>. Needs the worktree served on 127.0.0.1:8947.
import { chromium } from "playwright";
const out = process.argv[2];
const b = await chromium.launch();
for (const v of (process.argv[3] ?? "a,b").split(",")) for (const [w, h] of [[1712, 1000], [2560, 1440]]) {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1, colorScheme: "dark" });
  await p.goto(`http://127.0.0.1:8947/docs/sidebar-study/variant-${v}.html`, { waitUntil: "networkidle" });
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: `${out}/variant-${v}-${w}x${h}.png` });
  const bad = await p.evaluate(() => [...document.querySelectorAll("body *")].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).map((e) => { const s = getComputedStyle(e); return [e.textContent.trim().slice(0, 20), parseFloat(s.fontSize), s.color, s.fontFamily.split(",")[0]]; }).filter((x) => x[1] < 11.5));
  const font = await p.evaluate(() => getComputedStyle(document.body).fontFamily.split(",")[0] + " loaded=" + [...document.fonts].some((f) => f.family.replace(/"/g, "") === "IBM Plex Sans Variable" && f.status === "loaded"));
  if (!font.endsWith("true")) throw new Error("IBM Plex Sans Variable not loaded for " + v);
  console.log(v, w, "font:", font, "under 11.5px:", JSON.stringify(bad));
  await p.close();
}
await b.close();
