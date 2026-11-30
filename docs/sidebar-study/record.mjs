// Run inside WSL from ~/canopy-browser: node record.mjs <outDir>. Records the motion study at 1712x1000 as webm plus keyframes.
import { chromium } from "playwright";
const out = process.argv[2];
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1712, height: 1000 }, deviceScaleFactor: 1, colorScheme: "dark", recordVideo: { dir: out, size: { width: 1712, height: 1000 } } });
const p = await ctx.newPage();
await p.goto("http://127.0.0.1:8947/docs/sidebar-study/motion-study.html", { waitUntil: "networkidle" });
await p.evaluate(() => document.fonts.ready);
await p.waitForTimeout(900);
// 1. hover a card, then scroll so the large title collapses, then back
await p.hover(".card:nth-child(2)"); await p.waitForTimeout(500);
for (let y = 0; y <= 240; y += 12) { await p.evaluate((v) => { document.querySelector("#scrollp").scrollTop = v; }, y); await p.waitForTimeout(16); }
await p.waitForTimeout(700);
await p.screenshot({ path: `${out}/key-1-collapsed-title.png` });
for (let y = 240; y >= 0; y -= 16) { await p.evaluate((v) => { document.querySelector("#scrollp").scrollTop = v; }, y); await p.waitForTimeout(16); }
await p.waitForTimeout(500);
// 2. approve in place
await p.click("#approve"); await p.waitForTimeout(900);
await p.screenshot({ path: `${out}/key-2-approval-sheet.png` });
await p.click("#approve2"); await p.waitForTimeout(1400);
await p.screenshot({ path: `${out}/key-3-approved.png` });
// 3. open a chat from the sidebar: container transform
await p.click(".nav .child >> nth=0"); await p.waitForTimeout(1300);
await p.screenshot({ path: `${out}/key-4-chat-open.png` });
await p.click("[data-tab=home]"); await p.waitForTimeout(800);
await p.click(".nav .child >> nth=1"); await p.waitForTimeout(1300);
await p.waitForTimeout(400);
const video = p.video();
await ctx.close();
const path = await video.path();
console.log("video", path);
await b.close();
