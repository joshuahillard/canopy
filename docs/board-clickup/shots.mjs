// Board screenshots. Run inside WSL after copying this file to ~/canopy-browser:
//   wsl -d Ubuntu-24.04 -- bash -lc 'cd ~/canopy-browser && node shots.mjs http://127.0.0.1:8801 /mnt/c/Users/joshb/AppData/Local/Temp/canopy-night-board/shots'
import { chromium } from "playwright";
import fs from "node:fs";
const [base = "http://127.0.0.1:8801", out = "./shots"] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch();

async function open(theme, width = 1440, height = 900) {
  const ctx = await b.newContext({ viewport: { width, height } });
  await ctx.addInitScript((t) => { try { localStorage.setItem("canopy.settings", JSON.stringify({ theme: t })); } catch {} }, theme);
  const p = await ctx.newPage();
  await p.goto(`${base}/?view=board`, { waitUntil: "networkidle" });
  await p.waitForTimeout(1500);
  return p;
}
async function pick(p, label, value) {
  const sel = p.locator("label.tb-field", { hasText: label }).locator("select");
  if (!(await sel.count())) { console.log(`control not found: ${label}`); return false; }
  try { await sel.selectOption({ label: value }); await p.waitForTimeout(600); return true; }
  catch (e) { console.log(`could not set ${label}=${value}: ${e.message.split("\n")[0]}`); return false; }
}
const shot = async (p, name) => { await p.screenshot({ path: `${out}/${name}.png` }); console.log("saved", name); };

for (const theme of ["light", "dark"]) {
  const p = await open(theme);
  await shot(p, `status-${theme}`);
  if (await pick(p, "Group by", "Owner")) await shot(p, `owner-${theme}`);
  await pick(p, "Group by", "Status");
  if (await pick(p, "Swimlanes", "Owner")) await shot(p, `status-by-owner-lanes-${theme}`);
  await pick(p, "Swimlanes", "None");
  const att = p.getByRole("button", { name: /Attention/ });
  if (await att.count()) { await att.first().click(); await p.waitForTimeout(800); await shot(p, `attention-${theme}`); } else console.log("control not found: Attention");
  await p.context().close();
}
for (const w of [1280, 1024]) {
  const p = await open("light", w, 800);
  await shot(p, `status-${w}`);
  await p.context().close();
}
await b.close();
