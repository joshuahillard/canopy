// Headless interaction checks. Run inside WSL (copy to ~/canopy-browser):
//   node check.mjs http://127.0.0.1:8801
import { chromium } from "playwright";
import fs from "node:fs";
const base = process.argv[2] || "http://127.0.0.1:8801";
const FILE = "/mnt/c/Users/joshb/AppData/Local/Temp/canopy-night-board/vault/Canopy/Boards/Fixture Board.md";
const BAK = "/mnt/c/Users/joshb/AppData/Local/Temp/canopy-night-board/fixture-backup.md";
if (!fs.existsSync(BAK)) fs.copyFileSync(FILE, BAK);
const read = () => fs.readFileSync(FILE, "utf8");
const errors = []; let puts = 0;
const rec = (n, ok, ev) => console.log(`${ok ? "PASS" : "FAIL"} ${n}: ${ev}`);
const cardBlock = (txt, title) => { const i = txt.indexOf(`] ${title}`); if (i < 0) return ""; const j = txt.indexOf("\n- [", i); return txt.slice(i, j < 0 ? undefined : j); };
const settings = () => { const m = read().match(/```\n(\{[\s\S]*?\})\n```/); return m ? JSON.parse(m[1]) : {}; };

// seed an unknown line on a known card
fs.writeFileSync(FILE, read().replace("    updated:: 2026-11-01\n- [ ] Test help center", "    updated:: 2026-11-01\n    zzcustom:: keepme\n- [ ] Test help center"));

const b = await chromium.launch();
async function open() {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();
  p.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 160)); });
  p.on("pageerror", (e) => errors.push("pageerror " + e.message.slice(0, 160)));
  p.on("request", (r) => { if (r.method() === "PUT" && r.url().includes("/api/boards/file")) puts++; });
  await p.goto(`${base}/?view=board`, { waitUntil: "networkidle" });
  await p.waitForTimeout(1500);
  return p;
}
const sel = (p, label, v) => p.locator("label.tb-field", { hasText: label }).locator("select").selectOption({ label: v });
const cards = (p) => p.locator("[data-card-id]:not(.is-editing)").count();
const settle = (p) => p.waitForTimeout(1500);
const step = async (n, f) => { try { await f(); } catch (e) { rec(n, false, "exception " + e.message.split("\n")[0]); } };
const p = await open();

await step("1 collapse persists", async () => {
  await p.getByRole("button", { name: /^List actions for Done/ }).click();
  await p.getByRole("menuitem", { name: "Collapse" }).click(); await settle(p);
  const lc = read().match(/"list-collapse":\[[^\]]*\]/)?.[0];
  await p.reload({ waitUntil: "networkidle" }); await p.waitForTimeout(1200);
  const strip = await p.locator(".bd-col.is-collapsed").count();
  rec("1 collapse persists", strip > 0 && !!lc, `file ${lc}; collapsed strips after reload ${strip}`);
  if (strip) await p.locator(".bd-col-strip").first().click();
  await settle(p);
});

await step("2 WIP state", async () => {
  const c = await p.locator(".bd-col-count.is-over, .bd-col-count.is-at").evaluateAll((els) => els.map((e) => e.className + " " + e.textContent + " " + getComputedStyle(e).color + "/" + getComputedStyle(e).backgroundColor));
  rec("2 WIP state", c.length > 0, c.join(" | ") || "no is-at/is-over header (wip In progress 12, Review 6)");
});

await step("3 owner drag", async () => {
  await sel(p, "Group by", "Owner"); await p.waitForTimeout(600);
  const src = p.locator("[data-card-id]", { hasText: "Test pricing table" }).first();
  const dst = p.locator('section.bd-col[aria-label^="Theo Grant"] .bd-cards').first();
  const before = cardBlock(read(), "Test pricing table");
  await src.dragTo(dst); await settle(p);
  const after = cardBlock(read(), "Test pricing table");
  const ok = /owner:: Theo Grant/.test(after) && /zzcustom:: keepme/.test(after) && /updated:: \d{4}-\d\d-\d\d/.test(after) && !/updated:: 2026-11-01/.test(after);
  rec("3 owner drag", ok, `before owner ${before.match(/owner:: .*/)?.[0]}; after: ${after.replace(/\n\s+/g, " ; ").slice(0, 260)}`);
});

await step("4 swimlanes", async () => {
  await sel(p, "Group by", "Status"); await sel(p, "Swimlanes", "Owner"); await p.waitForTimeout(600);
  const n = await p.locator(".bd-lane").count();
  rec("4 swimlanes", n >= 2, `${n} .bd-lane rows`);
  await sel(p, "Swimlanes", "None");
});

await step("5 filters", async () => {
  const n0 = await cards(p);
  await p.getByRole("button", { name: /^Priority/ }).first().click();
  await p.getByLabel("Urgent", { exact: true }).check(); await p.keyboard.press("Escape"); await p.waitForTimeout(500);
  const n1 = await cards(p);
  await p.getByRole("button", { name: "Overdue" }).click(); await p.waitForTimeout(500);
  const n2 = await cards(p);
  await p.getByRole("button", { name: "Clear all" }).click(); await p.waitForTimeout(500);
  const n3 = await cards(p);
  rec("5 filters", n1 < n0 && n2 <= n1 && n3 === n0, `all ${n0}, urgent ${n1}, +overdue ${n2}, cleared ${n3}`);
});

await step("6 sort due", async () => {
  const dues = async () => p.locator('section.bd-col[aria-label^="In progress"] .bd-due').evaluateAll((e) => e.map((x) => x.getAttribute("title")));
  const a = await dues(); await sel(p, "Sort", "Due date"); await p.waitForTimeout(600); const s = await dues();
  const sorted = s.every((v, i) => i === 0 || !v || !s[i - 1] || s[i - 1] <= v);
  rec("6 sort due", JSON.stringify(a) !== JSON.stringify(s) && sorted, `manual ${a.slice(0, 4)} -> due ${s.slice(0, 4)}`);
  await sel(p, "Sort", "Manual");
});

await step("7 me mode", async () => {
  const n0 = await cards(p);
  await p.getByRole("button", { name: "Me", exact: true }).click(); await p.waitForTimeout(600);
  const n1 = await cards(p);
  const mine = read().split(/\n(?=- \[)/).filter((x) => /(owner|second-owner):: Ada Park/.test(x)).length;
  rec("7 me mode", n1 === mine && n1 < n0, `shown ${n1} of ${n0}; cards with Ada Park in file ${mine}`);
  await p.getByRole("button", { name: "Me", exact: true }).click();
});

await step("8 named view persists", async () => {
  await p.getByRole("button", { name: "Blocked" }).click();
  await p.getByRole("button", { name: "Save view" }).click();
  await p.getByLabel("View name").fill("Check view"); await p.keyboard.press("Enter"); await settle(p);
  const saved = settings().canopy?.views?.map((v) => v.name);
  await p.getByRole("tab", { name: "Board" }).click(); await p.waitForTimeout(400);
  await p.reload({ waitUntil: "networkidle" }); await p.waitForTimeout(1200);
  const tab = await p.getByRole("tab", { name: /Check view/ }).count();
  rec("8 named view persists", !!saved?.includes("Check view") && tab > 0, `settings views ${JSON.stringify(saved)}; tab after reload ${tab}`);
  await p.getByRole("tab", { name: "Board" }).click(); await p.waitForTimeout(400);
});

await step("9 bulk", async () => {
  const t1 = "Test help center", t2 = "Draft status report";
  const base0 = puts;
  await p.locator("[data-card-id]", { hasText: t1 }).first().click({ modifiers: ["Shift"] });
  await p.locator("[data-card-id]", { hasText: t2 }).first().click({ modifiers: ["Shift"] });
  await p.getByRole("button", { name: "Set priority on selected cards" }).click();
  await p.getByRole("menuitemradio", { name: "High", exact: true }).click(); await settle(p);
  const afterPrio = puts - base0;
  await p.locator("[data-card-id]", { hasText: t1 }).first().click({ modifiers: ["Shift"] });
  await p.locator("[data-card-id]", { hasText: t2 }).first().click({ modifiers: ["Shift"] });
  await p.getByRole("button", { name: "Move selected cards to column" }).click();
  await p.getByRole("menuitemradio", { name: "Review", exact: true }).click(); await settle(p);
  const txt = read(); const rv = txt.slice(txt.indexOf("## Review"), txt.indexOf("## Done"));
  const ok = [t1, t2].every((t) => /priority:: High/.test(cardBlock(txt, t)) && rv.includes(t));
  rec("9 bulk", ok, `High=${[t1, t2].map((t) => /priority:: High/.test(cardBlock(txt, t)))}, in Review=${[t1, t2].map((t) => rv.includes(t))}; PUTs ${afterPrio} for priority, ${puts - base0} total (each bar action is its own save and clears selection)`);
});

await step("10 detail health", async () => {
  const count = () => (read().match(/health:: Off track/g) || []).length;
  const before = count();
  await p.locator("[data-card-id]", { hasText: "Tune pricing table" }).first().click(); await p.waitForTimeout(600);
  await p.locator('[role="dialog"] select[id$="-health"]').selectOption({ label: "Off track" }); await settle(p);
  rec("10 detail health", count() === before + 1, `"health:: Off track" count ${before} -> ${count()}`);
  await p.getByRole("button", { name: "Close card details" }).click(); await p.waitForTimeout(300);
});

await step("11 attention row", async () => {
  await p.getByRole("button", { name: /^Attention/ }).click(); await p.waitForTimeout(500);
  const row = p.locator(".at-row").first(); const title = (await row.locator(".at-row-title").textContent())?.trim();
  await row.click(); await p.waitForTimeout(600);
  const v = await p.getByLabel("Card title").inputValue().catch(() => null);
  rec("11 attention row", v !== null && !!title?.startsWith(v.slice(0, 10)), `row "${title}", detail title "${v}"`);
});

console.log("console errors:", errors.length ? errors.join(" || ") : "none");
await b.close();
fs.copyFileSync(BAK, FILE);
console.log("board file restored");
