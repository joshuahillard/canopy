import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export * from './model.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const M = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

const NOW = new Date(2026, 11, 20, 14, 0).getTime(); // Sun Dec 20 2026, 2 pm local
const at = (dayOffset, h, m = 0) => new Date(2026, 11, 20 + dayOffset, h, m).getTime();
const agent = (id, crew, over = {}) => ({ id, name: id, crew, cadence: 'daily', status: 'ok', lastAt: null, nextAt: null, needs: 0, summary: `${id} summary`, report: null, runs7: 0, expected7: 7, days: [0, 0, 0, 0, 0, 0, 0], retries: 0, failures: 0, ...over });
const need = (id, crew, over = {}) => ({ id, title: id, kind: 'batch', crew, agent: 'a', context: '', due: null, report: null, severity: 'low', ...over });
const fleet = (over = {}) => ({
  generatedAt: NOW - 120000, vault: '/v', ok: true,
  crews: [{ id: 'c1', name: 'One', color: 'var(--cc-1)', agents: ['a', 'b'] }, { id: 'c2', name: 'Two', color: 'var(--cc-2)', agents: ['c'] }],
  agents: [
    agent('a', 'c1', { status: 'wait', runs7: 5, needs: 2, failures: 1, days: [1, 1, 1, 0, 0, 1, 1], lastAt: at(0, 13) }),
    agent('b', 'c1', { status: 'ok', runs7: 3, days: [0, 0, 1, 1, 0, 0, 1], lastAt: at(0, 9), retries: 2 }),
    agent('c', 'c2', { status: 'soon', nextAt: at(1, 8), days: [0, 0, 0, 0, 0, 0, 0] }),
  ],
  needs: [], runs: [], problems: [], outputs: [], ...over,
});

test('lastDays ends today, oldest first', () => {
  const d = M.lastDays(NOW, 7);
  assert.equal(d.length, 7);
  assert.equal(d[6], new Date(2026, 11, 20).getTime());
  assert.equal(d[0], new Date(2026, 11, 14).getTime());
});

test('runsByDay stacks by crew', () => {
  const f = fleet({ runs: [
    { agent: 'a', at: at(0, 9), subject: '', retry: false, files: [] },
    { agent: 'b', at: at(0, 10), subject: '', retry: false, files: [] },
    { agent: 'c', at: at(-1, 10), subject: '', retry: false, files: [] },
    { agent: 'a', at: at(-30, 10), subject: '', retry: false, files: [] },
  ] });
  const r = M.runsByDay(f, M.lastDays(NOW, 7));
  assert.equal(r[6].total, 2);
  assert.deepEqual(r[6].byCrew, { c1: 2 });
  assert.deepEqual(r[5].byCrew, { c2: 1 });
});

test('needsByDay is flat without dates and steps up with them', () => {
  const days = M.lastDays(NOW, 7);
  assert.deepEqual(M.needsByDay([need('x', 'c1'), need('y', 'c1')], days), [2, 2, 2, 2, 2, 2, 2]);
  const n = M.needsByDay([need('x', 'c1', { report: '20 Outputs/Cloud/t/report-2026-12-18.md' }), need('y', 'c1')], days);
  assert.deepEqual(n, [1, 1, 1, 1, 2, 2, 2]);
  assert.deepEqual(M.needsByDay([need('z', 'c1', { due: '2027-01-05' })], days), [0, 0, 0, 0, 0, 0, 1]);
});

test('kpis', () => {
  const k = M.kpis(fleet({ needs: [need('x', 'c1'), need('y', 'c1', { kind: 'gap' })], problems: [{ agent: 'a', at: at(0, 8), kind: 'harness', line: 'l' }] }), NOW);
  assert.deepEqual(k.map((x) => x.value), [2, 2, 2, 1]);
  assert.equal(k[0].meta, '2 ran today · 1 not started');
  assert.equal(k[1].spark.length, 7);
  assert.equal(k[3].meta, '1 harness · 0 gap · 0 flagged');
});

test('crew health and cards', () => {
  const f = fleet();
  const cards = M.crewCards(f, NOW);
  assert.equal(cards[0].health.label, 'Needs you');
  assert.equal(cards[0].line, 'a summary');
  assert.equal(cards[0].ranToday, 2);
  assert.equal(cards[1].health.label, 'Starts Mon');
  assert.equal(cards[1].next, at(1, 8));
  assert.equal(M.crewHealth([agent('x', 'c1', { status: 'busy' }), agent('y', 'c1')]).label, 'Running');
  assert.equal(M.crewHealth([agent('y', 'c1')]).label, 'Healthy');
});

test('fleet sort and filter', () => {
  const f = fleet();
  assert.deepEqual(M.fleetSort(f.agents).map((a) => a.id), ['a', 'b', 'c']);
  assert.deepEqual(M.fleetFilter(f.agents, f.crews, 'two').map((a) => a.id), ['c']);
  assert.deepEqual(M.fleetFilter(f.agents, f.crews, ' B ').map((a) => a.id), ['b']);
  assert.equal(M.fleetFilter(f.agents, f.crews, '').length, 3);
});

test('outcomes split runs into done, needs you and skipped', () => {
  const o = M.outcomes(fleet());
  assert.equal(o[0].total, 8);
  assert.equal(o[0].wait, 2);
  assert.equal(o[0].skipped, 1);
  assert.equal(o[0].done, 5);
  assert.equal(o[1].total, 0);
});

test('heatmap counts runs by weekday row and hour column', () => {
  const f = fleet({ runs: [
    { agent: 'a', at: at(0, 13, 5), subject: '', retry: false, files: [] },
    { agent: 'a', at: at(0, 13, 40), subject: '', retry: false, files: [] },
    { agent: 'a', at: at(0, 3), subject: '', retry: false, files: [] },
    { agent: 'a', at: at(-10, 7), subject: '', retry: false, files: [] },
  ] });
  const g = M.heatmap(f, NOW, 7);
  assert.equal(g.length, 7);
  assert.equal(g[6][7], 2); // Sunday, 1 pm
  assert.equal(g.flat().reduce((a, b) => a + b, 0), 2);
  assert.equal(M.heatmap(f, NOW, 14).flat().reduce((a, b) => a + b, 0), 3);
});

test('needsByCrew groups, ranks by severity and keeps the highest', () => {
  const f = fleet({ needs: [need('x', 'c2', { severity: 'low' }), need('y', 'c1', { severity: 'med' }), need('z', 'c1', { severity: 'high' })] });
  const g = M.needsByCrew(f);
  assert.deepEqual(g.map((x) => x.crew.id), ['c1', 'c2']);
  assert.equal(g[0].severity, 'high');
  assert.deepEqual(g[0].needs.map((n) => n.id), ['z', 'y']);
});

test('latestRun, todayTicks', () => {
  const runs = [
    { agent: 'a', at: at(0, 13), subject: 's1', retry: false, files: [] },
    { agent: 'b', at: at(0, 6), subject: 's2', retry: false, files: [] },
    { agent: 'b', at: at(0, 5, 59), subject: 's3', retry: false, files: [] },
    { agent: 'b', at: at(0, 21, 1), subject: 's4', retry: false, files: [] },
    { agent: 'b', at: at(-1, 12), subject: 's5', retry: false, files: [] },
  ];
  assert.equal(M.latestRun(runs).subject, 's4');
  assert.equal(M.latestRun([]), null);
  const t = M.todayTicks(fleet({ runs }), NOW);
  assert.equal(t.length, 2);
  assert.equal(Math.round(t.find((x) => x.agent === 'b').pct), 0);
  assert.equal(Math.round(t.find((x) => x.agent === 'a').pct), 47);
  assert.equal(t[0].crew, 'c1');
});

test('outputsTree groups two folders deep, biggest first', () => {
  const t = M.outputsTree([
    { path: '20 Outputs/Daily Agenda/a.md', agent: 'a', at: 1 },
    { path: '20 Outputs/Daily Agenda/b.md', agent: 'b', at: 2 },
    { path: '20 Outputs/Cloud/t/2026-12-20.md', agent: 'a', at: 3 },
    { path: 'Operations/x.md', agent: 'a', at: 3 },
    { path: 'root.md', agent: 'a', at: 3 },
  ]);
  assert.deepEqual(t.map((x) => x.folder), ['20 Outputs/Daily Agenda', '(vault root)', '20 Outputs/Cloud', 'Operations']);
  assert.deepEqual(t[0].files.map((x) => x.name), ['b.md', 'a.md']);
  assert.equal(t[2].files[0].name, 't/2026-12-20.md');
});

test('folderRows collapses a folder with more than six files by subfolder', () => {
  const files = Array.from({ length: 8 }, (_, i) => ({ name: `task-${i % 3}/f${i}.md`, path: `p/${i}`, agent: 'a', at: 10 - i }));
  const rows = M.folderRows({ folder: 'x', files });
  assert.deepEqual(rows.map((r) => r.name), ['task-0 · 3 files', 'task-1 · 3 files', 'task-2 · 2 files']);
  assert.equal(rows[0].path, 'p/0');
  assert.equal(M.folderRows({ folder: 'x', files: files.slice(0, 2) }).length, 2);
});

test('todayFiles merges outputs with files from today\'s runs', () => {
  const f = fleet({ outputs: [{ path: 'x.md', agent: 'a', at: NOW - 1 }], runs: [
    { agent: 'b', at: NOW - 60000, subject: 's', retry: false, files: ['x.md', '20 Outputs/Cloud/b/2026-12-20.md'] },
    { agent: 'b', at: NOW - 2 * 86400000, subject: 's', retry: false, files: ['old.md'] },
  ] });
  const t = M.todayFiles(f, NOW);
  assert.deepEqual(t.map((o) => o.path).sort(), ['20 Outputs/Cloud/b/2026-12-20.md', 'x.md']);
  assert.equal(t.find((o) => o.path === 'x.md').agent, 'a');
});

test('obsidianUrl, retryAgents, subtitle, times', () => {
  assert.equal(M.obsidianUrl('/v', 'a b.md'), 'obsidian://open?path=%2Fv%2Fa%20b.md');
  assert.equal(M.obsidianUrl('/v', null), null);
  assert.equal(M.obsidianUrl(null, 'a.md'), null);
  assert.deepEqual(M.retryAgents(fleet().agents).map((a) => a.id), ['b']);
  assert.equal(M.subtitle(fleet({ needs: [need('x', 'c1')] }), NOW), 'Sun Dec 20 · fleet healthy · 1 action needs you · work vault read 2 min ago');
  assert.equal(M.fmtTime(at(0, 13, 5)), '1:05 pm');
  assert.equal(M.fmtWhen(at(1, 7, 30), NOW), 'Mon 7:30 am');
  assert.equal(M.fmtWhen(at(0, 7, 30), NOW), '7:30 am');
  assert.equal(M.fmtWhen(at(-9, 7, 30), NOW), 'Dec 11');
  assert.equal(M.fmtWhen(null, NOW), '');
});

test('sparkPoints', () => {
  const s = M.sparkPoints([0, 5, 10], 96, 32);
  assert.equal(s.points.split(' ').length, 3);
  assert.equal(s.last[0], 96);
  assert.equal(s.last[1], 2);
});
