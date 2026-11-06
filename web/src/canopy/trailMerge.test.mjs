import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isCut, mergeTrails, needsTrails, trailSeen } from './trailMerge.ts';

const e = (n, extra = {}) => ({ ts: `2026-11-01T00:00:${String(n).padStart(2, '0')}Z`, kind: 'tool', text: `t${n}`, ...extra });
const cut = (extra = {}) => ({ agent_id: 'w', last_seen: e(9).ts, tool_count: 9, trail: [e(8), e(9)], trail_summary: { tools: 9, edits: 0, last: null, files: [], total: 9 }, ...extra });
const ses = (w) => ({ key: 'H:s', subagents: { w } });
const all = Array.from({ length: 9 }, (_, i) => e(i + 1));

test('a worker is cut when the state sent a trail summary', () => {
  assert.equal(isCut(cut()), true);
  assert.equal(isCut(cut({ trail_summary: undefined })), false);
  assert.equal(needsTrails(ses(cut())), true);
  assert.equal(needsTrails(ses(cut({ trail_summary: undefined }))), false);
});

test('a current fetch replaces the trail; no fetch leaves the session as sent', () => {
  const s = ses(cut());
  assert.equal(mergeTrails(s, undefined), s);
  assert.equal(mergeTrails(s, {}), s);
  const out = mergeTrails(s, { w: { seen: trailSeen(s.subagents.w), trail: all } });
  assert.equal(out.subagents.w.trail.length, 9);
  assert.equal(out.subagents.w.trail_summary.total, 9);
});

test('a fetch behind the worker keeps its steps and adds the newer tail', () => {
  const s = ses(cut());
  const out = mergeTrails(s, { w: { seen: 'old', trail: all.slice(0, 7) } });
  assert.deepEqual(out.subagents.w.trail.map(t => t.text), ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9']);
});

test('an uncut worker is never replaced', () => {
  const s = ses(cut({ trail_summary: undefined }));
  assert.equal(mergeTrails(s, { w: { seen: trailSeen(s.subagents.w), trail: all } }), s);
});

test('a cut worker stays cut after live events grow its trail to the summary total', () => {
  const grown = cut({ trail: Array.from({ length: 9 }, (_, i) => e(i + 1)).slice(-2).concat(Array.from({ length: 7 }, (_, i) => e(10 + i))), last_seen: e(16).ts, tool_count: 16 });
  assert.ok(grown.trail.length >= grown.trail_summary.total);
  assert.equal(isCut(grown), true);
  assert.equal(needsTrails(ses(grown)), true);
  const out = mergeTrails(ses(grown), { w: { seen: 'old', trail: all } });
  assert.equal(out.subagents.w.trail.length, 16);
});

test('a failed full trail fetch is asked for again, even for a finished worker', () => {
  const src = readFileSync(new URL('./useFullTrails.ts', import.meta.url), 'utf8');
  assert.match(src, /\.catch\(failed\)/);
  assert.match(src, /if \(!body\?\.trails\) return failed\(\);/);
  assert.match(src, /\}, \[session\?\.key, fingerprint, failures\]\);/);
});

test('a failed fetch waits the full retry delay, so renders in between do not ask again', () => {
  const src = readFileSync(new URL('./useFullTrails.ts', import.meta.url), 'utf8');
  assert.match(src, /const failed = \(\) => \{ setTimeout\(\(\) => \{ failures\+\+; listeners\.forEach\(l => l\(\)\); \}, RETRY_MS\); \};/);
  assert.equal(src.match(/failures\+\+/g).length, 1);
});
