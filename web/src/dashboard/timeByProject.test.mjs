import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { build } from '../../node_modules/esbuild/lib/main.js';

const bundle = await build({
  stdin: { contents: "export * from './timeByProject.ts';", resolveDir: fileURLToPath(new URL('.', import.meta.url)), loader: 'ts' },
  bundle: true, write: false, format: 'esm', platform: 'browser',
  define: { 'location.search': '""', 'process.env.NODE_ENV': '"production"' },
  loader: { '.css': 'empty' },
});
const { factsProductivity, productivity, windowOf, activeIntervals, projectOf, topicOf, pctChange, fmtDuration, GAP_CAP_MS } =
  await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`);

// Wednesday 2026-11-04, 14:00 local time.
const now = new Date(2026, 10, 4, 14, 0, 0).getTime();
const key = (daysAgo) => { const d = new Date(now); d.setDate(d.getDate() - daysAgo); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const day = (ago, bySession, agents = {}) => ({
  day: key(ago), byModel: {}, byFolder: {}, agents, bySession,
  activeMinutes: Object.values(bySession).reduce((n, s) => n + s.minutes, 0), hours: Array(24).fill(0),
});
const sess = (folder, minutes, tokens = 1000, cost = 1) => ({ folder, minutes, tokens, cost, engine: 'claude' });
const projects = [
  { id: 'MAIN', name: 'Vault', host: 'MAIN', folder: 'C:/Users/j/Library Nook', color: 'green' },
  { id: 'MAIN2', name: 'Canopy', host: 'MAIN', folder: 'C:/Users/j/canopy', color: 'blue' },
  { id: 'MAINALL', name: 'Whole PC', host: 'MAIN', folder: null, color: null },
  { id: 'STREAM', name: 'Stream', host: 'STREAM', folder: 'D:/stuff', color: 'pink' },
];
const base = (usage, sessions = {}) => ({ usage, sessions, local: 'MAIN', projects });

test('windows cover today, 7 and 30 days and the equal stretch before', () => {
  const w = windowOf('days7', now);
  assert.deepEqual([new Date(w.from).getMonth(), new Date(w.from).getDate(), new Date(w.from).getHours()], [9, 29, 0]);
  assert.equal(Math.round((w.prevTo + 1 - w.prevFrom) / 86_400_000), 7);
  assert.equal(w.prevTo + 1, w.from);
  assert.equal(windowOf('today', now).days, 1);
  assert.equal(windowOf('year', now).days, 30);
});

test('time goes to the project whose folder holds the chat, deepest folder first', () => {
  assert.equal(projectOf('MAIN', 'C:\\Users\\j\\Library Nook\\Notes', projects).id, 'MAIN');
  assert.equal(projectOf('MAIN', 'C:/Users/j/canopy/web', projects).id, 'MAIN2');
  assert.equal(projectOf('MAIN', 'C:/elsewhere', projects).id, 'MAINALL');
  assert.equal(projectOf('STREAM', 'C:/elsewhere', projects), null);
  assert.equal(projectOf('MAIN', 'C:/Users/j/Library Nook', [{ ...projects[0], archived: true }]), null);
});

test('topics use the folder name, and worktree folders count under their repo', () => {
  assert.equal(topicOf('C:/Users/j/canopy'), 'canopy');
  assert.equal(topicOf('C:/Users/j/Personal/canopy-lanes/batch4'), 'canopy');
  assert.equal(topicOf('C:\\Users\\j\\Library Nook\\'), 'Library Nook');
  assert.equal(topicOf(''), 'Unknown');
  assert.equal(topicOf('C:/Users/j/notes/scratchpad'), 'scratchpad', 'an ordinary folder is its own topic');
  assert.equal(topicOf('C:/Users/j/canopy/lanes'), 'lanes');
  assert.equal(topicOf('C:/Users/j/canopy-lanes/lane-2'), 'canopy');
});

test('projects and topics add up the minutes of this PC from the usage scan', () => {
  const usage = [
    day(1, { a: sess('C:/Users/j/Library Nook', 60, 3000, 3), b: sess('C:/Users/j/canopy/web', 30, 1500, 1.5) }),
    day(2, { a: sess('C:/Users/j/Library Nook', 30, 1000, 1), c: sess('C:/other', 15) }),
    day(20, { z: sess('C:/Users/j/Library Nook', 600) }),
  ];
  const p = productivity(base(usage), 'days7', now);
  assert.equal(p.cur.ms, 135 * 60_000);
  assert.deepEqual(p.byProject.map((s) => [s.name, s.ms / 60_000, s.chats]), [['Vault', 90, 1], ['Canopy', 30, 1], ['Whole PC', 15, 1]]);
  assert.equal(p.byProject[0].tokens, 4000);
  assert.equal(Math.round(p.byProject[0].share * 100), 67);
  assert.deepEqual(p.byTopic.map((s) => s.name), ['Library Nook', 'web', 'other']);
  const month = productivity(base(usage), 'days30', now);
  assert.equal(month.byProject[0].ms / 60_000, 690);
});

test('each range reads its own days and compares with the stretch before it', () => {
  const usage = [day(0, { a: sess('C:/x', 20) }), day(1, { a: sess('C:/x', 40) }), day(8, { b: sess('C:/x', 30) })];
  const today = productivity(base(usage), 'today', now);
  assert.equal(today.cur.ms / 60_000, 20);
  assert.equal(today.prev.ms / 60_000, 40);
  const week = productivity(base(usage), 'days7', now);
  assert.equal(week.cur.ms / 60_000, 60);
  assert.equal(week.prev.ms / 60_000, 30);
  assert.equal(pctChange(week.cur.ms, week.prev.ms), 100);
  assert.equal(pctChange(5, 0), null);
});

test('agents run add up the dispatches and chats finished leave out chats still running', () => {
  const usage = [day(0, { live: sess('C:/x', 10), done: sess('C:/x', 10) }, { Explore: { ok: 3, failed: 1 }, Plan: { ok: 2, failed: 0 } })];
  const sessions = { k: { key: 'k', host: 'MAIN', session_id: 'live', status: 'working', started: new Date(now - 60_000).toISOString(), last_seen: new Date(now - 1000).toISOString(), trail: [], subagents: {} } };
  const p = productivity(base(usage, sessions), 'today', now);
  assert.equal(p.cur.agents, 6);
  assert.equal(p.cur.chats, 2);
  assert.equal(p.cur.finished, 1);
});

test('chats on another PC count by the span between their events, with long pauses capped', () => {
  const t = (min) => new Date(now - min * 60_000).toISOString();
  const trail = [{ ts: t(60) }, { ts: t(58) }, { ts: t(30) }].map((e) => ({ ...e, kind: 'tool', text: '', iteration: 1 }));
  const remote = { key: 'S:r', host: 'STREAM', session_id: 'r', cwd: 'D:/stuff/app', status: 'idle', started: t(60), last_seen: t(30), trail, subagents: {}, tokens: { input: 1000, output: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 } };
  const iv = activeIntervals(remote, now);
  // 2 minutes, then a 28 minute pause counted as 5.
  assert.equal(iv.reduce((n, [a, b]) => n + (b - a), 0), 2 * 60_000 + GAP_CAP_MS);
  const p = productivity(base([], { r: remote }), 'today', now);
  assert.equal(p.cur.ms, 7 * 60_000);
  assert.equal(p.byProject[0].name, 'Stream');
  assert.equal(p.byTopic[0].name, 'app');
  assert.equal(p.byProject[0].tokens, 1000);
});

test('this PC chats from hooks are not counted twice', () => {
  const t = (min) => new Date(now - min * 60_000).toISOString();
  const trail = [{ ts: t(10) }, { ts: t(8) }].map((e) => ({ ...e, kind: 'tool', text: '', iteration: 1 }));
  const mine = { key: 'MAIN:m', host: 'MAIN', session_id: 'm', cwd: 'C:/x', status: 'idle', started: t(10), last_seen: t(8), trail, subagents: {} };
  const p = productivity(base([day(0, { m: sess('C:/x', 2) })], { m: mine }), 'today', now);
  assert.equal(p.cur.ms, 2 * 60_000);
});

test('more than seven projects fold into Other projects, and an empty range gives empty rows', () => {
  const many = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`s${i}`, sess(`C:/p${i}`, 10 + i)]));
  const p = productivity({ ...base([day(0, many)]), projects: Array.from({ length: 10 }, (_, i) => ({ id: `P${i}`, name: `P${i}`, host: 'MAIN', folder: `C:/p${i}`, color: null })) }, 'today', now);
  assert.equal(p.byProject.length, 8);
  assert.equal(p.byProject[7].name, 'Other projects');
  assert.equal(p.byProject.reduce((n, s) => n + s.ms, 0), p.cur.ms);
  const none = productivity(base([]), 'days7', now);
  assert.deepEqual([none.cur.ms, none.byProject.length, none.buckets.length], [0, 0, 7]);
});

test('buckets are hours for today and days for longer ranges', () => {
  const d = day(0, { a: sess('C:/x', 5) });
  d.hours[9] = 5;
  const today = productivity(base([d]), 'today', now);
  assert.equal(today.buckets.length, 24);
  assert.equal(today.buckets[9].ms, 5 * 60_000);
  const week = productivity(base([d, day(3, { b: sess('C:/x', 12) })]), 'days7', now);
  assert.equal(week.buckets.length, 7);
  assert.deepEqual(week.buckets.map((b) => b.ms / 60_000).filter(Boolean), [12, 5]);
});

test('durations read as minutes or hours and minutes', () => {
  assert.equal(fmtDuration(42 * 60_000), '42 min');
  assert.equal(fmtDuration(185 * 60_000), '3 h 05 min');
});

test('chats hidden by Start fresh (old: true) are not counted', () => {
  const d = day(0, { a: sess('C:/Users/j/canopy', 30), b: { ...sess('C:/Users/j/canopy', 20), old: true } });
  const r = productivity(base([d]), 'today', now);
  assert.equal(r.cur.chats, 1);
  assert.equal(r.byProject.reduce((n, s) => n + s.chats, 0), 1);
});

// Facts: content projects, wall-clock active time and per-day series.
const frow = (ago, session, project, folder, over = {}) => ({
  day: key(ago), hour: 10, session, engine: 'claude', host: 'MAIN', model: 'opus', folder, project,
  input: 100, output: 50, cacheWrite: 0, cacheRead: 0, cost: 1, msgs: 2, ...over,
});
const fsess = (project, folder, agentMinutes) => ({ title: null, project, folder, engine: 'claude', host: 'MAIN', started: '', last: '', agentMinutes, old: false });
const facts = () => ({
  generatedAt: 0, historySince: null,
  rows: [
    frow(1, 'a', 'Canopy', 'C:/Users/j/Library Nook'),
    frow(1, 'b', 'Canopy', 'C:/Users/j/canopy'),
    frow(2, 'c', 'Vault', 'C:/Users/j/Library Nook', { model: 'gpt-6', cost: 0 }),
    frow(9, 'd', 'Vault', 'C:/Users/j/Library Nook'),
  ],
  sessions: { a: fsess('Canopy', 'C:/Users/j/Library Nook', 60), b: fsess('Canopy', 'C:/Users/j/canopy', 30), c: fsess('Vault', 'C:/Users/j/Library Nook', 20), d: fsess('Vault', 'C:/Users/j/Library Nook', 40) },
  activeMinutes: { [key(1)]: 70, [key(2)]: 20, [key(9)]: 40 },
  tools: [], agents: [{ day: key(1), session: 'a', agent: 'foreman', ok: 2, failed: 1 }],
});

test('facts: projects are the Canopy projects, active time is wall clock, agent time is the sum', () => {
  const p = factsProductivity(facts(), 'days7', now, projects, new Set(['a']));
  assert.equal(p.cur.activeMin, 90);
  assert.equal(p.cur.agentMin, 110);
  assert.equal(p.cur.chats, 3);
  assert.equal(p.cur.finished, 2);
  assert.equal(p.cur.agents, 3);
  assert.deepEqual(p.byProject.map((s) => [s.name, s.ms / 60_000, s.chats]), [['Vault', 80, 2], ['Canopy', 30, 1], ['Whole PC', 0, 0], ['Stream', 0, 0]]);
  assert.equal(p.byProject[0].tokens, 300);
  assert.equal(p.byProject[0].color, 'green');
  assert.equal(p.byProject[1].subscription, false);
  assert.deepEqual(p.byFolder.map((s) => s.name), ['Library Nook', 'canopy']);
  assert.equal(p.prev.activeMin, 40);
  assert.equal(p.prev.agentMin, 40);
});

test('facts: series run per day, 7 to 30 days, ending at the range end', () => {
  const week = factsProductivity(facts(), 'days7', now, projects);
  assert.equal(week.series.active.length, 7);
  assert.equal(week.series.active.at(-1).day, key(0));
  assert.equal(week.series.active.at(-2).value, 70);
  assert.equal(week.series.agent.reduce((n, x) => n + x.value, 0), 110);
  const today = factsProductivity(facts(), 'today', now, projects);
  assert.equal(today.series.active.length, 7);
  assert.equal(today.cur.activeMin, 0);
  const all = factsProductivity(facts(), 'all', now, projects);
  assert.equal(all.series.active.length, 30);
  assert.equal(all.prev, null);
});

test('facts: nothing in range gives empty slices', () => {
  const p = factsProductivity({ ...facts(), rows: [], sessions: {}, activeMinutes: {}, agents: [] }, 'days7', now, projects);
  assert.deepEqual(p.byProject.map((s) => [s.name, s.ms]), projects.map((q) => [q.name, 0]));
  assert.equal(p.cur.activeMin, 0);
});

test('projectOf uses per-host folders and falls back to host + folder', () => {
  const projects = [
    { id: 'P', name: 'P', host: 'MAIN', folder: 'C:/Users/j/app', folders: { MAIN: 'C:/Users/j/app', STREAM: 'C:/Users/Josh/app' }, color: null },
    { id: 'Q', name: 'Q', host: 'MAIN', folder: 'C:/Users/j/other', color: null },
  ];
  assert.equal(projectOf('STREAM', 'C:/Users/Josh/app/x', projects).id, 'P');
  assert.equal(projectOf('MAIN', 'C:/Users/j/other/y', projects).id, 'Q');
  assert.equal(projectOf('STREAM', 'C:/Users/j/other/y', projects), null);
});

test('facts: a chat in a project folder lands under that project; projects without chats list as zero', () => {
  const only = projects.slice(0, 2).concat({ id: 'IDLE', name: 'Idle', host: 'MAIN', folder: 'C:/idle', color: null });
  const f = { ...facts(), rows: [frow(1, 'b', 'Wrong label', 'C:/Users/j/canopy'), frow(1, 'x', 'Other', 'C:/elsewhere')], sessions: {}, activeMinutes: {}, agents: [] };
  f.sessions = { b: fsess('Wrong label', 'C:/Users/j/canopy', 30), x: fsess('Other', 'C:/elsewhere', 10) };
  const p = factsProductivity(f, 'days7', now, only);
  assert.deepEqual(p.byProject.map((s) => [s.id, s.name, s.ms / 60_000, s.chats]),
    [['MAIN2', 'Canopy', 30, 1], [null, 'No project', 10, 1], ['MAIN', 'Vault', 0, 0], ['IDLE', 'Idle', 0, 0]]);
});
