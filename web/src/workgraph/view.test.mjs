import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: {
    contents: "export * from './model.ts'; export { heatGrid, heatTitle, levelOf } from './Heatmap.tsx'; export { flowGraph } from './FlowSankey.tsx'; export { histogram, nextDay, dayLabel } from './Scrubber.tsx'; export { focusLists, activeDays } from './FocusPanel.tsx';",
    resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'ts',
  },
  bundle: true, write: false, format: 'esm', platform: 'node', jsx: 'automatic',
  external: ['react', 'react-dom', 'recharts', 'lucide-react', 'motion', 'motion/*', 'clsx'],
});
const dir = fileURLToPath(new URL('.', import.meta.url));
const file = `${dir}.view-test-bundle.mjs`;
const { writeFileSync, rmSync } = await import('node:fs');
writeFileSync(file, bundle.outputFiles[0].text);
const M = await import(file);
rmSync(file);
const { decode, heatGrid, heatTitle, levelOf, flowGraph, histogram, nextDay, dayLabel, focusLists, activeDays } = M;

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
