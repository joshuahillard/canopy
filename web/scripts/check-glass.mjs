// Fails when a glass surface loses its backdrop blur or its fill gets too opaque. DESIGN.md section 5 explains it.
//   npm --prefix web run build, then npm --prefix web run check:glass
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const fails = [];
const fail = (m) => fails.push(m);
const read = (p) => fs.readFileSync(p, 'utf8');

// Static half: the spec, DESIGN.md and the CSS selector lists agree.
const specText = read(path.join(here, 'glass-spec.json'));
const spec = JSON.parse(specText);
const block = /```glass-spec\r?\n([\s\S]*?)\r?\n```/.exec(read(path.join(root, 'DESIGN.md')));
if (!block) fail('DESIGN.md has no glass-spec block');
else if (JSON.stringify(JSON.parse(block[1])) !== JSON.stringify(spec)) fail('DESIGN.md glass-spec block differs from web/scripts/glass-spec.json');

const css = read(path.join(root, 'web/src/ui/tokens.css'));
const listOf = (re, label) => {
  const m = re.exec(css);
  if (!m) { fail(`tokens.css: ${label} not found`); return null; }
  return m[1].split(',').map((s) => s.trim()).filter(Boolean).sort().join(', ');
};
const lists = {
  recipe: listOf(/^((?:\.[\w-]+,\s*)+\.[\w-]+)\s*\{\s*\n\s*--cg-kt/m, 'recipe selector list'),
  solid: listOf(/html\.cg-solid :is\(([^)]*)\)/, 'cg-solid rule'),
  supports: listOf(/@supports not[^{]*\{\s*\n\s*([^{]*)\{/, '@supports fallback'),
  reduced: listOf(/@media \(prefers-reduced-transparency: reduce\) \{\s*\n\s*(\.glass[^{]*)\{/, 'reduced-transparency rule'),
};
for (const [k, v] of Object.entries(lists)) if (v && lists.recipe && v !== lists.recipe) fail(`tokens.css: ${k} list differs from the recipe list`);

// Dynamic half: real computed styles in headless Chromium.
const dist = path.join(root, 'web/dist');
let ok = 0;
if (!fs.existsSync(path.join(dist, 'index.html'))) fail('web/dist is missing: run npm --prefix web run build first');
else {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'canopy-check-glass-'));
  process.env.CANOPY_DATA_ROOT = tmp;
  for (const k of ['CANOPY_DATA', 'CANOPY_SESSIONS', 'CANOPY_CONFIG', 'CANOPY_STANDALONE']) delete process.env[k];
  const { chromium } = await import(pathToFileURL(path.join(root, 'web/node_modules/@playwright/test/index.mjs')).href);
  const { createServer } = await import(pathToFileURL(path.join(root, 'server/server.mjs')).href);
  const server = createServer({ dataDir: path.join(tmp, 'events'), sessionsDir: path.join(tmp, 'sessions') });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try {
    await fetch(`${base}/hooks/UserPromptSubmit`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-host': 'TEST-PC' },
      body: JSON.stringify({ session_id: 'glass-check', cwd: 'C:/work/glass-check', prompt: 'Glass check chat' }),
    });
    browser = await chromium.launch();
    const page = await (await browser.newContext({ viewport: { width: 1712, height: 1000 }, colorScheme: 'dark' })).newPage();
    await page.addInitScript(() => localStorage.setItem('canopy.chatFilter', JSON.stringify({ everywhere: true })));
    const seen = new Map();
    const measure = (stage) => page.evaluate(({ surfaces }) => {
      const alpha = (c) => { const m = /\/\s*([\d.]+%?)\s*\)/.exec(c) || /rgba?\([^)]*,\s*([\d.]+)\)/.exec(c); if (!m) return 1; return m[1].endsWith('%') ? parseFloat(m[1]) / 100 : parseFloat(m[1]); };
      const out = [];
      for (const s of surfaces) {
        const el = [...document.querySelectorAll(s.selector)].find((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; });
        if (!el) { out.push({ selector: s.selector, found: false }); continue; }
        const cs = getComputedStyle(el);
        const bf = cs.backdropFilter || 'none';
        const blur = /blur\(([\d.]+)px\)/.exec(bf);
        out.push({ selector: s.selector, found: true, bf, blur: blur ? parseFloat(blur[1]) : 0, fill: alpha(cs.backgroundColor) });
      }
      return out;
    }, { surfaces: spec.surfaces }).then((rows) => rows.map((r) => ({ ...r, stage })));
    const record = (rows) => { for (const r of rows) { const prev = seen.get(r.selector); if (!prev || (r.found && !prev.found)) seen.set(r.selector, r); } };

    await page.goto(`${base}/?view=home`);
    await page.locator('[data-chat]').first().waitFor({ timeout: 20_000 });
    await page.waitForTimeout(500);
    record(await measure('home'));
    await page.locator('[data-chat]').first().click();
    await page.locator('.aw-chat-head').first().waitFor({ timeout: 20_000 });
    await page.waitForTimeout(500);
    record(await measure('chat'));
    await page.locator('[data-nav-id="projects"]').first().click();
    await page.locator('.aw-proj-sheet').first().waitFor({ timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(500);
    record(await measure('sheet'));
    await page.keyboard.press('Escape');

    for (const s of spec.surfaces) {
      const r = seen.get(s.selector);
      if (!r || !r.found) { if (s.required) fail(`${s.selector}: no visible element`); continue; }
      if (r.bf === 'none' || r.blur < spec.minBlurPx) fail(`${s.selector}: backdrop-filter "${r.bf}" is under the ${spec.minBlurPx}px blur floor (${r.stage})`);
      const max = Math.min(s.maxFill ?? spec.maxFillAlpha, spec.maxFillAlpha);
      if (r.fill > max + 0.001) fail(`${s.selector}: fill alpha ${r.fill.toFixed(2)} is above ${max} (${r.stage})`);
      ok++;
    }

    await page.evaluate(() => document.documentElement.classList.add('cg-solid'));
    const solid = await page.evaluate(() => { const e = document.querySelector('.aw-nav'); return e ? getComputedStyle(e).backdropFilter : 'missing'; });
    if (solid !== 'none') fail(`.aw-nav with cg-solid: backdrop-filter is "${solid}", expected none`);
  } catch (e) {
    fail(`browser run failed: ${e.message.split('\n')[0]}`);
  } finally {
    await browser?.close();
    server.closeClients();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (fails.length) { for (const f of fails) console.log(`check:glass: ${f}`); process.exit(1); }
console.log(`check:glass: ${ok} surfaces ok`);
