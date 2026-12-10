import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from '../../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: {
    contents: "export * from './model.ts'; export { heatGrid, heatTitle, levelOf } from './Heatmap.tsx'; export { flowGraph } from './FlowSankey.tsx'; export { histogram, nextDay, dayLabel } from './Scrubber.tsx'; export { focusLists, activeDays } from './FocusPanel.tsx'; export { panelRows } from './NotePanel.tsx'; export { rowsFor } from './FlowSankey.tsx'; export { FlowList } from './FlowList.tsx'; export { Heatmap } from './Heatmap.tsx'; export { kindCounts } from './nav.ts'; export { askPrompt, ageLabel, untilDate } from './actions.ts'; export { AttentionList } from './AttentionList.tsx';",
    resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic',
  plugins: [{
    name: 'route-stub',
    setup(b) {
      b.onResolve({ filter: /infra\/route$/ }, () => ({ path: 'route-stub', namespace: 'stub' }));
      b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const setInfraParams = () => {}; export const useInfraParams = () => new URLSearchParams();', loader: 'js' }));
    },
  }],
  external: ['react', 'react-dom', 'recharts', 'lucide-react', 'motion', 'motion/*', 'clsx'],
});
const dir = fileURLToPath(new URL('.', import.meta.url));
const file = `${dir}.view-test-bundle.mjs`;
const { writeFileSync, rmSync } = await import('node:fs');
writeFileSync(file, bundle.outputFiles[0].text);
const M = await import(pathToFileURL(file).href);
rmSync(file);
const { decode, heatGrid, heatTitle, levelOf, flowGraph, histogram, nextDay, dayLabel, focusLists, activeDays, panelRows, rowsFor, kindCounts, askPrompt, ageLabel, untilDate } = M;

const heat365 = Array.from({ length: 365 }, (_, i) => {
  const d = new Date(2025, 11, 10 + i, 12);
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { date: iso, total: i % 7, commits: i % 3 };
});

test('heatGrid pads to 53x7 and puts the first day on its weekday row', () => {
  const { cells, months } = heatGrid(heat365);
  assert.equal(cells.length, 371);
  const lead = cells.findIndex((c) => c);
  assert.equal(lead, new Date(2025, 11, 10, 12).getDay());
  assert.equal(cells.filter(Boolean).length, 365);
  assert.ok(months.length >= 11 && months.every((m, i) => i === 0 || m.col - months[i - 1].col >= 3));
});

test('heat tooltip and levels', () => {
  assert.equal(heatTitle({ date: '2025-12-03', total: 12, commits: 2 }), 'Dec 3: 12 events, 2 commits');
  assert.equal(heatTitle({ date: '2025-12-03', total: 1, commits: 1 }), 'Dec 3: 1 event, 1 commit');
  assert.equal(levelOf(0, [1, 2, 3, 4]), 0);
  assert.equal(levelOf(9, [1, 2, 3, 4]), 4);
});

test('flowGraph derives the sinks and drops empty links', () => {
  const g = flowGraph({ asks: 10, tickets: 6, shipped: 4, askToTicket: 5, askToShipped: 3, ticketToShipped: 4 });
  assert.deepEqual(g.nodes.map((n) => [n.name, n.count]), [['Ask', 10], ['Ticket', 6], ['Shipped', 4], ['No ticket', 5], ['Not shipped', 2]]);
  assert.equal(g.links.length, 4);
  assert.equal(flowGraph({ asks: 0, tickets: 0, shipped: 0, askToTicket: 0, askToShipped: 0, ticketToShipped: 0 }), null);
  assert.equal(flowGraph({ asks: 3, tickets: 0, shipped: 0, askToTicket: 0, askToShipped: 0, ticketToShipped: 0 }).links.length, 1);
  const shippedOnly = flowGraph({ asks: 0, tickets: 0, shipped: 2, askToTicket: 0, askToShipped: 0, ticketToShipped: 0 });
  assert.deepEqual(shippedOnly.links, [{ source: 5, target: 2, value: 2 }]);
});

test('scrubber helpers', () => {
  assert.deepEqual(histogram([[0, 1, 0, 2], [3, 0, 4]], 3), [1, 4, 2]);
  assert.equal(nextDay(null, 90), 0);
  assert.equal(nextDay(88, 90), 89);
  assert.equal(nextDay(89, 90), null);
  assert.equal(dayLabel('2025-12-30', 2, { month: 'short', day: 'numeric' }), 'Jan 1');
});

const payload = {
  kinds: ['customer', 'output', 'meeting', 'other'],
  nodes: [['C/Northwind.md', 0, 'Northwind'], ['O/Q4 plan.md', 1, 'Q4 plan'], ['O/NW-212 SSO.md', 1, 'NW-212 SSO callback'], ['M/Weekly sync.md', 2, 'Weekly sync'], ['X/Misc.md', 3, 'Misc']],
  links: [[0, 1], [0, 2], [0, 3], [0, 4]],
  start: '2025-12-01', days: 3, act: [[0, 1, 0, 2], [1, 0, 0, 1]], n14: [3, 1, 0, 0, 0],
};

test('focusLists sorts neighbors into outputs, tickets and meetings', () => {
  const m = decode(payload);
  const l = focusLists(m, 0);
  assert.equal(l.outputCount, 2);
  assert.equal(l.ticketCount, 1);
  assert.equal(l.tickets[0].meta, 'NW-212');
  assert.equal(l.meetingCount, 1);
  assert.equal(l.outputs[0].title, 'Q4 plan');
});

test('activeDays counts days with activity in the window', () => {
  const m = decode(payload);
  assert.equal(activeDays(m, 0, 2), 2);
  assert.equal(activeDays(m, 0, 0), 1);
  assert.equal(activeDays(m, 4, 2), 0);
});

test('panelRows sorts links and backlinks by degree and caps at 50', () => {
  const m = { degree: Uint32Array.from([0, 1, 5, 3, ...Array(60).fill(2)]), out: [[1, 2, 3], ...Array(63).fill([])], inn: [Array.from({ length: 60 }, (_, k) => k + 4)] };
  const r = panelRows(m, 0);
  assert.deepEqual(r.links, [2, 3, 1]);
  assert.equal(r.backlinks.length, 50);
  assert.deepEqual(panelRows({ degree: new Uint32Array(1), out: [], inn: [] }, 0), { links: [], backlinks: [] });
});

test('rowsFor filters session rows by segment bits', () => {
  const rows = [['a', '2025-12-01', 'r', 1, 0], ['b', '2025-12-01', 'r', 3, 1], ['c', '2025-12-02', 'r', 7, 2], ['d', '2025-12-02', 'r', 2, 0]];
  const ids = (s) => rowsFor(rows, s).map((r) => r[0]).join('');
  assert.equal(ids('asks'), 'abc');
  assert.equal(ids('tickets'), 'bcd');
  assert.equal(ids('shipped'), 'c');
  assert.equal(ids('noTicket'), 'a');
  assert.equal(ids('notShipped'), 'bd');
  assert.deepEqual(rowsFor(undefined, 'asks'), []);
});

test('panel components are exported functions', () => {
  assert.equal(typeof M.FlowList, 'function');
  assert.equal(typeof M.Heatmap, 'function');
});

const widePayload = {
  kinds: ['customer', 'output', 'meeting', 'hub'],
  nodes: [...Array.from({ length: 6 }, (_, k) => [`c/C${k}.md`, 0, `Cust ${k}`]), ...Array.from({ length: 5 }, (_, k) => [`o/O${k}.md`, 1, `Out ${k}`]), ['m/M.md', 2, 'Meet'], ['h/H.md', 3, 'Hub']],
  links: [], start: '2025-12-01', days: 1, act: [], n14: Array(13).fill(0),
};
const wide = decode(widePayload);

test('kindCounts shows visible against total under a mask', () => {
  assert.deepEqual(kindCounts(wide).map(([l, n, , v]) => [l, n, v]), [['customer', 6, 6], ['output', 5, 5], ['other', 2, 2]]);
  const mask = new Uint8Array(13).fill(1);
  mask[0] = mask[1] = mask[6] = mask[11] = 0;
  const rows = kindCounts(wide, mask);
  assert.deepEqual(rows.map(([l, n, , v]) => [l, n, v]), [['customer', 6, 4], ['output', 5, 4], ['other', 2, 1]]);
  assert.deepEqual(rows[2][2], ['meeting', 'hub']);
});

test('askPrompt names the note and its links but carries no body', () => {
  const m = decode({ ...payload, links: [[0, 1], [0, 2], [0, 3], [0, 4], [1, 2]] });
  const p = askPrompt(m, 0);
  assert.equal(p, 'Note: C/Northwind.md\nTitle: Northwind\nKind: customer\nLinks: Q4 plan, NW-212 SSO callback, Weekly sync, Misc\n\nWhat should I do about this note?');
  const big = decode({ ...widePayload, kinds: ['customer'], links: Array.from({ length: 12 }, (_, k) => [0, k + 1]) });
  assert.match(askPrompt(big, 0), /Links: Cust 1, Cust 2, Cust 3, Cust 4, Cust 5, Out 0, Out 1, Out 2, \+4 more\n/);
  const flagged = { ...m, attn: new Map([[0, { r: 1, since: '2025-11-01', why: 'Customer not synced in 30 days' }]]) };
  assert.match(askPrompt(flagged, 0), /\nAttention: Customer not synced in 30 days\n\nWhat/);
});

test('age and snooze dates', () => {
  const now = Date.parse('2025-12-10T12:00:00');
  assert.equal(ageLabel('2025-12-10', now), 'today');
  assert.equal(ageLabel('2025-12-09', now), '1 day');
  assert.equal(ageLabel('2025-11-10', now), '30 days');
  assert.equal(ageLabel('nope', now), '');
  assert.equal(untilDate(7, new Date(2025, 11, 28)), '2026-01-04');
  assert.equal(typeof M.AttentionList, 'function');
});
