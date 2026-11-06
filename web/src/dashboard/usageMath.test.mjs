import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentRows, bucketSeries, costGroups, dailySeries, grainFor, spanDays, dayValues, errorRateWords, folderRows, hourTotals, inRange, modelRows, streaks, timelineBars, totals } from './usageMath.ts';

const now = new Date(2026, 10, 2, 1, 0).getTime();
const day = (d, byModel, extra = {}) => ({ day: d, byModel, byFolder: {}, agents: {}, activeMinutes: 0, ...extra });
const days = [
  day('2026-10-01', { 'claude-opus-5-5': { tokens: 100, cost: 1, msgs: 2 } }),
  day('2026-10-31', { 'claude-opus-5-5': { tokens: 50, cost: 0.5, msgs: 1 }, 'gpt-6-astra': { tokens: 30, cost: 0, msgs: 3 } },
    { activeMinutes: 12, byFolder: { 'C:\\repo\\a': { tokens: 80, cost: 0.5 } }, agents: { codex: { ok: 2, failed: 1 } } }),
  day('2026-11-01', { 'claude-opus-5-5': { tokens: 10, cost: 0.1, msgs: 1 } },
    { byFolder: { 'c:\\repo\\a\\': { tokens: 10, cost: 0.1 } }, agents: { codex: { ok: 1, failed: 0 }, Explore: { ok: 2, failed: 0 } } }),
  day('2026-11-02', { 'claude-opus-5-5': { tokens: 5, cost: 0.05, msgs: 1 } }),
];

test('ranges cut on local day boundaries', () => {
  assert.deepEqual(inRange(days, 'today', now).map(d => d.day), ['2026-11-02']);
  assert.deepEqual(inRange(days, 'days7', now).map(d => d.day), ['2026-10-31', '2026-11-01', '2026-11-02']);
  assert.equal(inRange(days, 'days90', now).length, 4);
});

test('day values filter by model and drop empty days', () => {
  assert.deepEqual(dayValues(days, 'tokens', 'gpt-6-astra'), { '2026-10-31': 30 });
  assert.equal(dayValues(days, 'cost')['2026-10-31'], 0.5);
});

test('totals, models, folders and agents aggregate across days', () => {
  const t = totals(days);
  assert.deepEqual({ ...t, cost: Math.round(t.cost * 100) / 100 }, { tokens: 195, cost: 1.65, msgs: 8, activeMinutes: 12 });
  const models = modelRows(days);
  assert.equal(models[0].model, 'claude-opus-5-5');
  assert.equal(models[0].tokens, 165);
  const folders = folderRows(days);
  assert.equal(folders.length, 1, 'trailing slash and case merge');
  assert.equal(folders[0].tokens, 90);
  assert.deepEqual(agentRows(days)[0], { type: 'codex', ok: 3, failed: 1 });
});

test('daily series zero-fills the range', () => {
  const s = dailySeries(days, 'days7', now, 'tokens');
  assert.equal(s.length, 7);
  assert.equal(s.at(-1).day, '2026-11-02');
  assert.equal(s.at(-3).value, 80);
  assert.equal(s[0].value, 0);
});

test('streaks count consecutive days', () => {
  assert.deepEqual(streaks(dayValues(days, 'tokens'), now), { longest: 3, current: 3 });
  assert.deepEqual(streaks({ '2026-10-01': 1 }, now), { longest: 1, current: 0 });
});

test('hour cells, top sessions and month to date', async () => {
  const { hourCells, sessionRows, monthToDate } = await import('./usageMath.ts');
  const hours = new Array(24).fill(0); hours[14] = 30;
  const ds = [
    day('2026-11-01', { 'claude-opus-5-5': { tokens: 10, cost: 2, msgs: 1 } }, { hours, bySession: { a: { tokens: 10, cost: 2, engine: 'claude', folder: 'x' } } }),
    day('2026-11-02', { 'claude-opus-5-5': { tokens: 5, cost: 1, msgs: 1 } }, { bySession: { a: { tokens: 5, cost: 1, engine: 'claude', folder: 'x' }, b: { tokens: 50, cost: 0, engine: 'codex', folder: 'y' } } }),
  ];
  assert.equal(hourCells(ds)[0][14], 30, 'Nov 1 2026 is a Sunday');
  const top = sessionRows(ds);
  assert.deepEqual(top.map(r => [r.id, r.cost, r.lastDay]), [['a', 3, '2026-11-02'], ['b', 0, '2026-11-02']]);
  const mtd = monthToDate(ds, now);
  assert.deepEqual(mtd.series, [2, 1]);
  assert.equal(mtd.spent, 3);
  assert.equal(mtd.daysInMonth, 30);
  assert.equal(mtd.dailyAverage, 2 / 30, 'average of the 30 days before today');
  assert.equal(mtd.projected, 3 + (2 / 30) * 28);
  assert.equal(mtd.lastMonth, 0);
});

test('tool rows, cache totals and CSV', async () => {
  const { toolRows, cacheTotals, usageCsv } = await import('./usageMath.ts');
  const ds = [
    day('2026-11-01', { m: { tokens: 1, cost: 2, msgs: 1 } }, { tools: { Bash: { calls: 3, errors: 1 } }, cache: { m: { reads: 100, saved: 0.5 } } }),
    day('2026-11-02', { m: { tokens: 1, cost: 1, msgs: 1 } }, { tools: { Bash: { calls: 1, errors: 0 }, Read: { calls: 9, errors: 0 } } }),
  ];
  assert.deepEqual(toolRows(ds), [{ name: 'Read', calls: 9, errors: 0 }, { name: 'Bash', calls: 4, errors: 1 }]);
  assert.deepEqual(cacheTotals(ds), { reads: 100, saved: 0.5, cost: 3, series: [0.5, 0] });
  assert.equal(usageCsv(ds), 'day,model,tokens,cost_usd,messages\n2026-11-01,"m",1,2.0000,1\n2026-11-02,"m",1,1.0000,1\n');
  assert.ok(usageCsv([day('2026-11-01', { '=cmd,"x"': { tokens: 1, cost: 0, msgs: 1 } })]).includes('2026-11-01,"\'=cmd,""x""",1,'));
});

test('period change compares full days only', async () => {
  const { periodChange } = await import('./usageMath.ts');
  // now is Nov 2: the last 1 full day is Nov 1 (10 tokens), the day before is Oct 31 (80 tokens).
  assert.equal(periodChange(days, 'today', now, 'tokens'), null);
  assert.equal(periodChange(days, 'year', now, 'tokens'), null);
  assert.equal(periodChange(days, 'days7', now, 'tokens'), null, 'no baseline in Oct 19 to 25');
  // 30 full days: Oct 3 to Nov 1 = 80 + 10 = 90; the 30 before: Sep 3 to Oct 2 includes Oct 1 = 100.
  assert.equal(periodChange(days, 'days30', now, 'tokens'), null, 'history starts Oct 1, inside the earlier window');
  const longer = [day('2026-09-01', { m: { tokens: 1, cost: 0, msgs: 1 } }), ...days];
  assert.equal(periodChange(longer, 'days30', now, 'tokens'), 'Last 30 full days down 10% on the 30 before');
  const big = [day('2026-10-31', { m: { tokens: 1500, cost: 0, msgs: 1 } }), day('2026-10-30', { m: { tokens: 100, cost: 0, msgs: 1 } })];
  assert.equal(periodChange(big, 'days7', now, 'tokens'), null, 'Oct 30 is inside the current 7 full days');
});

test('folders merge across PCs and user names from the home folder down', async () => {
  const { folderRows, homeRelative } = await import('./usageMath.ts');
  const win = (p) => p.split('/').join(String.fromCharCode(92));
  assert.equal(homeRelative(win('C:/Users/Josh/Documents/Vault/')), '~/Documents/Vault');
  assert.equal(homeRelative('/home/ana/code/app'), '~/code/app');
  assert.equal(homeRelative('D:/work/app'), 'D:/work/app');
  const rows = folderRows([day('2026-11-01', {}, { byFolder: { 'C:/Users/joshb/Documents/Vault': { tokens: 5, cost: 1 }, [win('C:/Users/Josh/Documents/Vault')]: { tokens: 3, cost: 1 } } })]);
  assert.deepEqual(rows.map(r => [r.path, r.tokens]), [['~/Documents/Vault', 8]]);
});

test('homeRelative keeps roots and names empty paths', async () => {
  const { homeRelative } = await import('./usageMath.ts');
  assert.equal(homeRelative(''), 'unknown');
  assert.equal(homeRelative('/'), '/');
  assert.equal(homeRelative('//?/C:/Users/ana/repo'), '~/repo');
});

test('error rate in words', () => {
  assert.equal(errorRateWords(100, 4), '4% errors');
  assert.equal(errorRateWords(200, 1), '0.5% errors');
  assert.equal(errorRateWords(10, 0), 'no errors');
  assert.equal(errorRateWords(2, 5), '100% errors');
});

test('timeline bars clip to the window and sort newest first', () => {
  const H = 3600_000, n = 10 * H;
  const bars = timelineBars([
    { key: 'old', since: n - 9 * H, last: n - 8 * H },
    { key: 'long', since: n - 5 * H, last: n - 1 * H },
    { key: 'edge', since: n - 5 * H, last: n - 3 * H },
    { key: 'dot', since: n - H, last: n - H },
    { key: 'gone', since: 0, last: 1 },
  ], n, 4 * H);
  assert.deepEqual(bars.map(b => b.key), ['long', 'dot', 'edge']);
  const long = bars.find(b => b.key === 'long');
  assert.equal(long.left, 0);
  assert.ok(Math.abs(long.width - 0.75) < 1e-9);
  assert.ok(bars.find(b => b.key === 'dot').width >= 0.006);
});

test('cost groups merge folders and flag subscription-only groups', () => {
  const plan = (m, e) => e === 'codex' || m.startsWith('gpt');
  const rows = [
    { folder: 'C:/Users/Josh/a', project: 'Canopy', engine: 'claude', model: 'claude-opus-5-5', cost: 2 },
    { folder: 'c:/users/josh/a/', project: 'Canopy', engine: 'claude', model: 'claude-opus-5-5', cost: 1 },
    { folder: 'C:/Users/Josh/b', project: 'Vault', engine: 'codex', model: 'gpt-6-astra', cost: 0 },
  ];
  const byFolder = costGroups(rows, 'folder', plan);
  assert.equal(byFolder.length, 2);
  assert.equal(byFolder[0].cost, 3);
  assert.equal(byFolder[0].subscription, false);
  const byProject = costGroups(rows, 'project', plan);
  assert.deepEqual(byProject.map(g => [g.label, g.subscription]), [['Canopy', false], ['Vault', true]]);
});

test('hour totals pick one day', () => {
  const r = (day, hour, msgs, input) => ({ day, hour, msgs, input, output: 1, cacheWrite: 0, cacheRead: 0 });
  const rows = [r('2026-11-02', 3, 2, 10), r('2026-11-02', 3, 1, 5), r('2026-11-01', 3, 9, 9)];
  assert.equal(hourTotals(rows, '2026-11-02', 'msgs')[3], 3);
  assert.equal(hourTotals(rows, '2026-11-02', 'tokens')[3], 17);
});

test('all time starts at the first day with usage and never drops history', () => {
  assert.equal(inRange(days, 'all', now).length, 4);
  assert.equal(spanDays(days, 'all', now), 33);
  assert.equal(spanDays([], 'all', now), 30);
  const old = [day('2024-01-01', { m: { tokens: 1, cost: 2, msgs: 1 } }), ...days];
  const s = dailySeries(old, 'all', now, 'cost');
  assert.equal(s.length, spanDays(old, 'all', now));
  assert.equal(s[0].day, '2024-01-01');
  assert.equal(s.at(-1).day, '2026-11-02');
  assert.equal(s.reduce((n, x) => n + x.value, 0), 2 + 1 + 0.5 + 0.1 + 0.05);
});

test('long spans bucket by week then month and keep every total', () => {
  assert.equal(grainFor(120), 'day');
  assert.equal(grainFor(121), 'week');
  assert.equal(grainFor(730), 'week');
  assert.equal(grainFor(731), 'month');
  const old = [day('2024-01-01', { m: { tokens: 1, cost: 2, msgs: 1 } }), ...days];
  const daily = dailySeries(old, 'all', now, 'cost');
  const weeks = bucketSeries(daily, 'week');
  assert.equal(weeks[0].day, '2024-01-01');
  assert.ok(weeks.length < daily.length / 6);
  assert.ok(weeks.every(w => new Date(w.day + 'T12:00:00').getDay() === 1));
  const months = bucketSeries(daily, 'month');
  assert.equal(months[0].day, '2024-01-01');
  assert.equal(months.at(-1).day, '2026-11-01');
  assert.equal(months.at(-1).byModel['claude-opus-5-5'], 0.1 + 0.05);
  const sum = (a) => Math.round(a.reduce((n, x) => n + x.value, 0) * 1e6);
  assert.equal(sum(weeks), sum(daily));
  assert.equal(sum(months), sum(daily));
  assert.equal(bucketSeries(daily, 'day'), daily);
});

test('errors with no calls in the period still show', () => {
  assert.equal(errorRateWords(0, 1), '1 error');
  assert.equal(errorRateWords(0, 3), '3 errors');
  assert.equal(errorRateWords(0, 0), 'no errors');
});

test('minutes and token counts roll over to the next unit instead of reading 60 min or 1000K', async () => {
  const { fmtMinutes, fmtTokenCount } = await import('./usageMath.ts');
  assert.equal(fmtMinutes(119.86), '2 h 00 min');
  assert.equal(fmtMinutes(59.6), '1 h 00 min');
  assert.equal(fmtMinutes(42.2), '42 min');
  assert.equal(fmtTokenCount(999.6), '1.0K');
  assert.equal(fmtTokenCount(999600), '1.0M');
  assert.equal(fmtTokenCount(999950000), '1.00B');
  assert.equal(fmtTokenCount(12345), '12.3K');
  assert.equal(fmtTokenCount(512), '512');
});

test('B156: a data set window sets the first and last bar', () => {
  const s = dailySeries(days, 'all', now, 'cost', { from: '2026-10-30', to: '2026-11-01' });
  assert.deepEqual(s.map((x) => x.day), ['2026-10-30', '2026-10-31', '2026-11-01']);
  assert.equal(dailySeries(days, 'all', now, 'cost', { from: '2026-02-27', to: '2026-03-02' }).length, 4);
});
