import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export * from './facts.ts'; export * from './factsChats.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const F = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);
const { factsFromUsage, dataSetWindow, filterFacts, metricTotal, breakdown, isAllowed, usageFromFacts, facetValues, formatMetric, factsChatRows, agentMinutesByDay } = F;

const now = new Date(2026, 10, 4, 14, 0, 0).getTime(); // 2026-11-04
const row = (day, session, over = {}) => ({
  day, hour: 10, session, engine: 'claude', host: 'MAIN-PC', model: 'opus', folder: 'C:/x/canopy', project: 'Canopy',
  input: 0, output: 0, cacheWrite: 0, cacheRead: 0, cost: 0, msgs: 0, ...over,
});
const sess = (over = {}) => ({ title: null, project: 'Canopy', folder: 'C:/x/canopy', engine: 'claude', host: 'MAIN-PC', started: '2026-11-01T00:00:00', last: '2026-11-04T00:00:00', agentMinutes: 0, old: false, ...over });
const facts = () => ({
  generatedAt: 1, historySince: '2026-11-02T00:00:00', activeMinutes: { '2026-11-02': 100, '2026-11-03': 50, '2026-10-01': 999 },
  rows: [
    row('2026-11-02', 'a', { hour: 9, input: 10, output: 20, cacheWrite: 30, cacheRead: 40, cost: 1, msgs: 4 }),
    row('2026-11-02', 'b', { hour: 14, engine: 'codex', host: 'STREAM-PC', model: 'gpt-6', project: 'Vault', folder: 'C:/x/vault', input: 5, output: 5, cost: 0, msgs: 2 }),
    row('2026-11-03', 'a', { hour: 9, input: 100, output: 0, cost: 2, msgs: 6 }),
    row('2026-10-01', 'c', { input: 1, output: 1, cost: 5, msgs: 1 }),
  ],
  sessions: {
    a: sess({ agentMinutes: 60 }),
    b: sess({ engine: 'codex', host: 'STREAM-PC', project: 'Vault', folder: 'C:/x/vault', agentMinutes: 30 }),
    c: sess({ agentMinutes: 7, old: true }),
  },
  tools: [
    { day: '2026-11-02', session: 'a', tool: 'Bash', calls: 10, errors: 2 },
    { day: '2026-11-02', session: 'b', tool: 'Edit', calls: 5, errors: 0 },
    { day: '2026-11-02', session: '_', tool: 'Read', calls: 3, errors: 1 },
    { day: '2026-10-01', session: 'c', tool: 'Bash', calls: 99, errors: 9 },
  ],
  agents: [
    { day: '2026-11-02', session: 'a', agent: 'foreman', ok: 3, failed: 1 },
    { day: '2026-11-02', session: 'b', agent: 'codex', ok: 2, failed: 0 },
    { day: '2026-11-02', session: '_', agent: 'Explore', ok: 1, failed: 0 },
  ],
});
const set = (over) => ({ id: 's', name: 'S', range: 'days90', ...over });

test('fallback maps /api/usage and keeps day totals', () => {
  const u = {
    generatedAt: 5, scanning: true, sources: [],
    days: [
      { day: '2026-11-02', byModel: { opus: { tokens: 1000, cost: 3, msgs: 7 } }, byFolder: {}, agents: { Explore: { ok: 2, failed: 1 } }, activeMinutes: 90,
        bySession: { s1: { tokens: 600, cost: 2, minutes: 40, engine: 'claude', folder: 'C:\\Users\\j\\canopy' }, s2: { tokens: 300, cost: 0.5, minutes: 10, engine: 'codex', folder: 'C:/Users/j/Library Nook', old: true } },
        tools: { Bash: { calls: 4, errors: 1 } } },
      { day: '2026-11-03', byModel: { opus: { tokens: 10, cost: 1, msgs: 1 }, 'gpt-6': { tokens: 20, cost: 0, msgs: 2 } }, byFolder: {}, agents: {}, activeMinutes: 5 },
    ],
  };
  const f = factsFromUsage(u);
  assert.equal(f.derived, true);
  assert.equal(f.scanning, true);
  assert.equal(metricTotal(f, 'tokens'), 1030);
  assert.ok(Math.abs(metricTotal(f, 'cost') - 4) < 1e-9);
  assert.equal(metricTotal(f, 'messages'), 10);
  assert.equal(f.sessions.s1.project, 'canopy');
  assert.equal(f.sessions.s1.agentMinutes, 40);
  assert.equal(f.sessions.s2.old, true);
  assert.equal(f.rows.find((r) => r.session === 's1').model, 'opus');
  assert.equal(f.rows.filter((r) => r.day === '2026-11-03').map((r) => r.model).sort().join(), 'gpt-6,opus');
  assert.equal(metricTotal(f, 'activeTime'), 95);
  assert.equal(metricTotal(f, 'chats'), 2);
  assert.equal(metricTotal(f, 'toolCalls'), 4);
  assert.equal(metricTotal(f, 'agentRuns'), 3);
  // Per-day cost and tokens equal the byModel totals even with the extra residual row.
  const back = usageFromFacts(f);
  assert.equal(back.days[0].byModel.opus.tokens, 1000);
  assert.equal(back.days[0].byModel.opus.msgs, 7);
  assert.equal(back.days[0].bySession.s1.minutes, 40);
});

test('multi-model day with sessions uses unknown model', () => {
  const f = factsFromUsage({ generatedAt: 0, scanning: false, sources: [], days: [
    { day: '2026-11-02', byModel: { a: { tokens: 5, cost: 1, msgs: 1 }, b: { tokens: 5, cost: 1, msgs: 1 } }, byFolder: {}, agents: {}, activeMinutes: 0,
      bySession: { s: { tokens: 6, cost: 1, engine: 'claude', folder: '/r/p' } } },
  ] });
  assert.equal(f.rows.find((r) => r.session === 's').model, 'unknown');
  assert.equal(metricTotal(f, 'tokens'), 10);
  assert.equal(metricTotal(f, 'cost'), 2);
});

test('window: relative, custom, inverted, null set uses range', () => {
  assert.deepEqual(dataSetWindow(null, 'days7', now), { from: '2026-10-29', to: '2026-11-04' });
  assert.deepEqual(dataSetWindow(null, 'today', now), { from: '2026-11-04', to: '2026-11-04' });
  assert.deepEqual(dataSetWindow(set({ range: 'days7' }), 'days90', now), { from: '2026-10-29', to: '2026-11-04' });
  assert.deepEqual(dataSetWindow(set({ range: 'custom', from: '2026-10-01', to: '2026-10-10' }), 'today', now), { from: '2026-10-01', to: '2026-10-10' });
  assert.deepEqual(dataSetWindow(set({ range: 'custom', from: '2026-10-10', to: '2026-10-01' }), 'today', now), { from: '2026-10-01', to: '2026-10-10' });
});

test('custom window is inclusive and cuts rows and active minutes', () => {
  const f = filterFacts(facts(), set({ range: 'custom', from: '2026-11-02', to: '2026-11-02' }), 'days7', now);
  assert.equal(f.rows.length, 2);
  assert.deepEqual(f.activeMinutes, { '2026-11-02': 100 });
  assert.equal(metricTotal(f, 'toolCalls'), 18);
});

test('null set cuts to the range', () => {
  const f = filterFacts(facts(), null, 'days7', now);
  assert.equal(f.rows.length, 3);
  assert.equal(f.sessions.c, undefined);
});

test('filters: project, engine, model, host, folder', () => {
  const base = facts();
  const by = (over) => filterFacts(base, set(over), 'days90', now);
  assert.equal(metricTotal(by({ project: ['Vault'] }), 'messages'), 2);
  assert.equal(metricTotal(by({ engine: ['codex'] }), 'chats'), 1);
  assert.equal(metricTotal(by({ model: ['opus'] }), 'chats'), 2);
  assert.equal(metricTotal(by({ host: ['STREAM-PC'] }), 'messages'), 2);
  assert.equal(metricTotal(by({ folder: ['C:/x/canopy'] }), 'messages'), 4 + 6 + 1);
  assert.deepEqual(Object.keys(by({ project: ['Vault'] }).sessions), ['b']);
});

test('tools and agents follow surviving sessions; unattributed ones go with a session-level filter', () => {
  const base = facts();
  const all = filterFacts(base, set(), 'days90', now);
  assert.equal(metricTotal(all, 'toolCalls'), 10 + 5 + 3 + 99);
  const v = filterFacts(base, set({ project: ['Vault'] }), 'days90', now);
  assert.equal(metricTotal(v, 'toolCalls'), 5);
  assert.equal(metricTotal(v, 'agentRuns'), 2);
});

test('agent filter keeps only chats that ran that agent', () => {
  const f = filterFacts(facts(), set({ agent: ['foreman'] }), 'days90', now);
  assert.deepEqual(Object.keys(f.sessions), ['a']);
  assert.equal(metricTotal(f, 'agentRuns'), 4);
  assert.equal(metricTotal(f, 'messages'), 4 + 6);
  assert.equal(metricTotal(f, 'toolCalls'), 10);
});

test('sinceFresh drops old chats with their rows, tools and agents', () => {
  const f = filterFacts(facts(), set({ sinceFresh: true }), 'days90', now);
  assert.equal(f.sessions.c, undefined);
  assert.ok(!f.rows.some((r) => r.session === 'c'));
  assert.ok(!f.tools.some((t) => t.session === 'c'));
  assert.equal(metricTotal(f, 'chats'), 2);
});

test('token totals per kind', () => {
  const f = filterFacts(facts(), null, 'days7', now);
  assert.equal(metricTotal(f, 'tokens'), 100 + 10 + 100);
  assert.equal(metricTotal(f, 'tokensNoCache'), 30 + 10 + 100);
  assert.equal(metricTotal(f, 'input'), 10 + 5 + 100);
  assert.equal(metricTotal(f, 'output'), 25);
  assert.equal(metricTotal(f, 'cacheWrite'), 30);
  assert.equal(metricTotal(f, 'cacheRead'), 40);
  assert.equal(metricTotal(f, 'cost'), 3);
});

test('activeTime is wall clock from activeMinutes, not the sum of chats', () => {
  const f = filterFacts(facts(), null, 'days7', now);
  assert.equal(metricTotal(f, 'activeTime'), 150);
  assert.equal(metricTotal(f, 'agentTime'), 90);
  assert.notEqual(metricTotal(f, 'activeTime'), metricTotal(f, 'agentTime'));
});

test('agent time sums the minutes of chats in rows', () => {
  const f = filterFacts(facts(), set({ project: ['Vault'] }), 'days90', now);
  assert.equal(metricTotal(f, 'agentTime'), 30);
  assert.equal(metricTotal(filterFacts(facts(), null, 'days90', now), 'agentTime'), 97);
});

test('breakdown none gives one row', () => {
  const r = breakdown(filterFacts(facts(), null, 'days7', now), 'cost', 'none');
  assert.equal(r.length, 1);
  assert.equal(r[0].value, 3);
});

test('breakdown by day zero fills the window and sums', () => {
  const f = filterFacts(facts(), null, 'days7', now);
  const r = breakdown(f, 'messages', 'day', { from: '2026-10-29', to: '2026-11-04' });
  assert.equal(r.length, 7);
  assert.deepEqual(r.map((x) => x.value), [0, 0, 0, 0, 6, 6, 0]);
  assert.equal(r.reduce((n, x) => n + x.value, 0), metricTotal(f, 'messages'));
  const at = breakdown(f, 'activeTime', 'day', { from: '2026-11-01', to: '2026-11-04' });
  assert.deepEqual(at.map((x) => x.value), [0, 100, 50, 0]);
});

test('breakdown by hour has 24 entries', () => {
  const r = breakdown(filterFacts(facts(), null, 'days7', now), 'messages', 'hour');
  assert.equal(r.length, 24);
  assert.equal(r[9].value, 10);
  assert.equal(r[14].value, 2);
});

test('breakdown limit folds the rest into Other and parts add up', () => {
  const f = filterFacts(facts(), null, 'days90', now);
  const all = breakdown(f, 'tokens', 'project');
  assert.deepEqual(all.map((x) => x.label), ['Canopy', 'Vault']);
  const rows = breakdown(f, 'messages', 'model', { limit: 1 });
  assert.equal(rows.length, 2);
  assert.equal(rows[1].label, 'Other');
  assert.equal(rows.reduce((n, x) => n + x.value, 0), metricTotal(f, 'messages'));
  for (const x of breakdown(f, 'tokens', 'project')) assert.equal(Object.values(x.parts).reduce((n, v) => n + v, 0), x.value);
  assert.deepEqual(Object.keys(all[0].parts).sort(), ['cacheRead', 'cacheWrite', 'input', 'output']);
  assert.deepEqual(Object.keys(breakdown(f, 'cost', 'project')[0].parts).sort(), ['gpt-6', 'opus'].filter((m) => m === 'opus'));
});

test('breakdown of tools and agents', () => {
  const f = filterFacts(facts(), null, 'days7', now);
  const t = breakdown(f, 'toolCalls', 'tool');
  assert.deepEqual(t.map((x) => [x.label, x.value]), [['Bash', 10], ['Edit', 5], ['Read', 3]]);
  const a = breakdown(f, 'agentRuns', 'agent');
  assert.equal(a[0].label, 'foreman');
  const byEngine = breakdown(f, 'toolCalls', 'engine');
  assert.equal(byEngine.find((x) => x.label === 'codex').value, 5);
  assert.equal(byEngine.find((x) => x.label === 'Unknown').value, 3);
});

test('chats breakdown counts distinct sessions', () => {
  const f = filterFacts(facts(), null, 'days7', now);
  assert.deepEqual(breakdown(f, 'chats', 'day', { from: '2026-11-02', to: '2026-11-03' }).map((x) => x.value), [2, 1]);
});

test('agent time breakdown by day sums to the total', () => {
  const f = filterFacts(facts(), null, 'days7', now);
  const r = breakdown(f, 'agentTime', 'day', { from: '2026-11-02', to: '2026-11-03' });
  assert.ok(Math.abs(r.reduce((n, x) => n + x.value, 0) - 90) < 1e-9);
});

test('isAllowed rejects combinations without data', () => {
  assert.equal(isAllowed('activeTime', 'day'), true);
  assert.equal(isAllowed('activeTime', 'none'), true);
  assert.equal(isAllowed('activeTime', 'project'), false);
  assert.equal(isAllowed('toolCalls', 'tool'), true);
  assert.equal(isAllowed('toolCalls', 'model'), false);
  assert.equal(isAllowed('toolCalls', 'hour'), false);
  assert.equal(isAllowed('agentRuns', 'agent'), true);
  assert.equal(isAllowed('agentRuns', 'tool'), false);
  assert.equal(isAllowed('cost', 'tool'), false);
  assert.equal(isAllowed('cost', 'agent'), false);
  assert.equal(isAllowed('tokens', 'hour'), true);
  assert.deepEqual(breakdown(facts(), 'cost', 'tool'), []);
});

test('empty facts', () => {
  const empty = { generatedAt: 0, historySince: null, rows: [], sessions: {}, activeMinutes: {}, tools: [], agents: [] };
  const f = filterFacts(empty, set(), 'days7', now);
  for (const m of ['tokens', 'cost', 'activeTime', 'agentTime', 'chats', 'toolCalls', 'agentRuns']) assert.equal(metricTotal(f, m), 0);
  assert.deepEqual(breakdown(f, 'cost', 'model'), []);
  assert.equal(breakdown(f, 'cost', 'day', { from: '2026-11-01', to: '2026-11-02' }).length, 2);
  assert.equal(usageFromFacts(f).days.length, 0);
  assert.deepEqual(facetValues(f).project, []);
});

test('usageFromFacts rebuilds days', () => {
  const u = usageFromFacts(filterFacts(facts(), null, 'days7', now));
  assert.deepEqual(u.days.map((d) => d.day), ['2026-11-02', '2026-11-03']);
  const d = u.days[0];
  assert.equal(d.byModel.opus.tokens, 60, 'input, output and cache writes, as /api/usage counts');
  assert.equal(d.byFolder['C:/x/canopy'].tokens, 60);
  assert.equal(d.activeMinutes, 100);
  assert.equal(d.bySession.a.minutes, 60 * (4 / 10));
  assert.equal(d.tools.Bash.calls, 10);
  assert.equal(d.agents.foreman.failed, 1);
  assert.equal(d.hours[9], 60 * (4 / 10));
  assert.equal(d.hours[14], 30);
});

test('facetValues are sorted and distinct', () => {
  const v = facetValues(facts());
  assert.deepEqual(v.project, ['Canopy', 'Vault']);
  assert.deepEqual(v.host, ['MAIN-PC', 'STREAM-PC']);
  assert.deepEqual(v.agent, ['Explore', 'codex', 'foreman'].sort((a, b) => a.localeCompare(b)));
});

test('formatMetric', () => {
  assert.equal(formatMetric('tokens', 1_234_567), '1.2M');
  assert.equal(formatMetric('tokens', 950), '950');
  assert.equal(formatMetric('tokens', 12_345), '12.3K');
  assert.equal(formatMetric('cost', 1.234), '$1.23');
  assert.equal(formatMetric('activeTime', 125), '2 h 05 min');
  assert.equal(formatMetric('agentTime', 45), '45 min');
  assert.equal(formatMetric('chats', 1234), '1,234');
});

test('factsChatRows includes old sessions, sorts by cost, carries project', () => {
  const rows = factsChatRows(facts(), 'all', now, 8);
  assert.deepEqual(rows.map(r => r.id), ['c', 'a', 'b']);
  const c = rows[0], a = rows[1];
  assert.equal(c.cost, 5); assert.equal(c.project, 'Canopy');
  assert.equal(a.cost, 3); assert.equal(a.tokens, 160); assert.equal(a.lastDay, '2026-11-03');
  assert.equal(rows[2].project, 'Vault'); assert.equal(rows[2].engine, 'codex');
  assert.equal(factsChatRows(facts(), 'all', now, 1).length, 1);
});

test('all time breakdown by day starts at the first day with data and buckets long spans', () => {
  const f = filterFacts(facts(), null, 'all', now);
  const w = dataSetWindow(null, 'all', now, f);
  assert.ok(w.from > '2026-01-01' && w.to === '2026-11-04', JSON.stringify(w));
  const short = breakdown(f, 'messages', 'day', w);
  assert.equal(short.length, Math.round((Date.UTC(2026, 10, 4) - Date.parse(w.from)) / 864e5) + 1);
  assert.equal(short.reduce((n, x) => n + x.value, 0), metricTotal(f, 'messages'));
  const rows = (n) => Array.from({ length: n }, (_, i) => {
    const d = new Date(2024, 0, 1 + i);
    return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, label: '', value: 1, parts: { a: 1 } };
  });
  const weeks = F.bucketDayRows(rows(300));
  assert.equal(weeks.length, 43);
  assert.equal(weeks[0].key, '2024-01-01');
  assert.equal(weeks.reduce((n, x) => n + x.value, 0), 300);
  assert.equal(weeks[0].parts.a, 7);
  const months = F.bucketDayRows(rows(800));
  assert.equal(months[0].key, '2024-01-01');
  assert.equal(months[0].value, 31);
  assert.equal(months[0].label, '2024-01');
  assert.equal(F.bucketDayRows(rows(100)).length, 100);
});

test('agent time for a window counts only that window, not each chat\'s whole history', () => {
  const f = {
    generatedAt: 1, historySince: null, activeMinutes: { '2026-11-03': 20, '2026-11-04': 10 }, tools: [], agents: [],
    rows: [row('2026-11-03', 'a', { msgs: 2 }), row('2026-11-04', 'a', { msgs: 1 })],
    sessions: { a: sess({ agentMinutes: 30 }) },
  };
  assert.equal(metricTotal(filterFacts(f, null, 'today', now), 'agentTime'), 10, 'spread by messages');
  const exact = { ...f, sessions: { a: sess({ agentMinutes: 30, minutesByDay: { '2026-11-03': 25, '2026-11-04': 5 } }) } };
  assert.equal(metricTotal(filterFacts(exact, null, 'today', now), 'agentTime'), 5, 'per-day minutes when known');
  assert.equal(metricTotal(filterFacts(exact, null, 'days7', now), 'agentTime'), 30);
});

test('active time follows data set chat filters', () => {
  const none = filterFacts(facts(), set({ project: ['Nope'] }), 'days90', now);
  assert.equal(metricTotal(none, 'activeTime'), 0, 'no matching chats, no active time');
  const vault = filterFacts(facts(), set({ project: ['Vault'] }), 'days90', now);
  assert.equal(metricTotal(vault, 'activeTime'), 30, 'capped by the kept chats\' minutes');
  assert.equal(metricTotal(filterFacts(facts(), set({ range: 'days7' }), 'days7', now), 'activeTime'), 150, 'no chat filter: wall clock');
});

test('a data set counts cache writes in tokens and fills cache reads per model', () => {
  const f = { generatedAt: 1, historySince: null, activeMinutes: {}, tools: [], agents: [], sessions: { a: sess() },
    rows: [row('2026-11-04', 'a', { model: 'claude-opus-5-5', input: 10, output: 20, cacheWrite: 30, cacheRead: 1_000_000 })] };
  const [d] = usageFromFacts(f).days;
  assert.equal(d.byModel['claude-opus-5-5'].tokens, 60);
  assert.equal(d.bySession.a.tokens, 60);
  assert.equal(d.cache['claude-opus-5-5'].reads, 1_000_000);
  assert.ok(d.cache['claude-opus-5-5'].saved > 0);
});

test('agent minutes per day stay daily over a long range', () => {
  const rows = [], minutesByDay = {};
  for (let i = 0; i < 200; i++) { const d = new Date(2026, 3, 1 + i); const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; rows.push(row(k, 'a', { msgs: 1 })); minutesByDay[k] = 10; }
  const f = filterFacts({ generatedAt: 1, historySince: null, activeMinutes: {}, tools: [], agents: [], rows, sessions: { a: sess({ agentMinutes: 2000, minutesByDay }) } }, null, 'year', now);
  const perDay = agentMinutesByDay(f);
  assert.equal(Object.keys(perDay).length, 200);
  assert.equal(perDay['2026-04-01'], 10);
  assert.equal(formatMetric('tokens', 999600), '1.0M');
});

test('known per-day agent minutes reach breakdowns and the usage shape unspread', () => {
  const f = { generatedAt: 1, historySince: null, activeMinutes: {}, tools: [], agents: [],
    rows: [row('2026-11-03', 'a', { msgs: 1 }), row('2026-11-04', 'a', { msgs: 1 })],
    sessions: { a: sess({ agentMinutes: 30, minutesByDay: { '2026-11-03': 25, '2026-11-04': 5 } }) } };
  for (const facts of [f, filterFacts(f, null, 'days7', now)]) {
    assert.deepEqual(breakdown(facts, 'agentTime', 'day').map((r) => r.value), [25, 5]);
    assert.deepEqual(usageFromFacts(facts).days.map((d) => d.bySession.a.minutes), [25, 5]);
  }
});

test('inCanopyProjects names chats by the Canopy project folder; others are No project', () => {
  const projects = [{ id: 'p1', name: 'Canopy app', host: 'MAIN-PC', folder: 'C:/x/canopy', color: null }];
  const f = F.inCanopyProjects(facts(), projects, 'MAIN-PC');
  assert.deepEqual(f.rows.map((r) => r.project), ['Canopy app', 'No project', 'Canopy app', 'Canopy app']);
  assert.equal(f.sessions.a.project, 'Canopy app');
  assert.equal(f.sessions.b.project, 'No project');
  assert.equal(F.inCanopyProjects({ ...facts(), rows: [row('2026-11-02', 'a', { host: '' })] }, projects, 'MAIN-PC').rows[0].project, 'Canopy app');
});
