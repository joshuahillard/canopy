// Writes a 60-card made-up Kanban board and serves it from a scratch Canopy server on 127.0.0.1:8801.
// Run from the repo root: node docs/board-clickup/make-fixture.mjs   (build the web bundle first for the page)
// All data lives under SCRATCH. Never touches real CanopyData, the live 8790 server or the real vault.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../../server/server.mjs';
import { createVault } from '../../server/vault.mjs';
import { createAuth } from '../../server/auth.mjs';

const SCRATCH = 'C:/Users/joshb/AppData/Local/Temp/canopy-night-board';
const PORT = 8801;
const BOARD = 'Canopy/Boards/Fixture Board.md';
const here = path.dirname(fileURLToPath(import.meta.url));

const people = ['Ada Park', 'Ravi Okafor', 'Mina Lund', 'Theo Grant'];
const clients = ['Juniper Labs', 'Northwind Bakery', 'Lumen Co'];
const types = ['Build', 'Fix', 'Research', 'Rollout'];
const prios = ['Urgent', 'High', 'Normal', 'Low'];
const health = ['On track', 'At risk', 'Off track'];
const lists = ['Intake', 'Next up', 'In progress', 'Review', 'Done'];
const verbs = ['Draft', 'Review', 'Wire up', 'Migrate', 'Audit', 'Polish', 'Plan', 'Test', 'Document', 'Tune'];
const things = ['onboarding flow', 'invoice export', 'search index', 'menu sync', 'alert rules', 'login page', 'pricing table', 'import job', 'help center', 'status report', 'cache layer', 'label printer'];

const today = new Date();
const day = (off) => { const d = new Date(today); d.setDate(d.getDate() + off); return d.toISOString().slice(0, 10); };
let seed = 7;
const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };

const cards = lists.map(() => []);
for (let i = 0; i < 60; i++) {
  const li = i < 10 ? 0 : i < 20 ? 1 : i < 38 ? 2 : i < 48 ? 3 : 4;
  let title = `${verbs[rnd(verbs.length)]} ${things[rnd(things.length)]}`;
  if (i === 40 || i === 41) title = 'Audit invoice export';          // duplicates
  if (i === 12) title = 'Audit invoice export';
  const done = li === 4;
  const owner = i === 9 ? null : people[i === 30 ? 0 : i === 31 ? 0 : i === 32 ? 0 : i === 33 ? 0 : rnd(4)]; // Ada overloaded, one unowned
  const f = [];
  if (owner) f.push(`owner:: ${owner}`);
  f.push(`client:: ${clients[rnd(3)]}`, `type:: ${types[rnd(4)]}`, `priority:: ${prios[rnd(4)]}`);
  if (li >= 1) f.push(`health:: ${health[rnd(3)]}`);
  const gap = i % 7 === 3; // missing size/start/acceptance
  if (!gap) f.push(`size:: ${[1, 2, 3, 5, 8][rnd(5)]}`, `start:: ${day(-rnd(20))}`, `acceptance:: Reviewed by the owner and signed off`);
  if (li === 2 && i % 5 === 0) f.push('blocked:: yes', 'blocked-reason:: Waiting on the client');
  const stale = li >= 1 && li <= 3 && i % 6 === 1;
  f.push(`updated:: ${day(stale ? -(14 + rnd(20)) : -rnd(4))}`);
  const due = done ? day(-rnd(10)) : day(i % 9 === 2 ? -(1 + rnd(8)) : rnd(30)); // some overdue
  const hasDue = !(i % 11 === 4);
  cards[li].push(`- [${done ? 'x' : ' '}] ${title}${hasDue ? ` @{${due}}` : ''}\n${f.map((l) => '    ' + l).join('\n')}`);
}

const settings = {
  'kanban-plugin': 'board',
  canopy: {
    people: people.map((name, i) => ({ name, color: ['blue', 'teal', 'purple', 'pink'][i] })),
    options: {
      client: clients.map((name, i) => ({ name, color: ['green', 'amber', 'purple'][i] })),
      type: types.map((name, i) => ({ name, color: ['blue', 'red', 'teal', 'orange'][i] })),
      priority: [{ name: 'Urgent', color: 'red' }, { name: 'High', color: 'orange' }, { name: 'Normal', color: 'blue' }, { name: 'Low', color: 'gray' }],
      health: [{ name: 'On track', color: 'green' }, { name: 'At risk', color: 'amber' }, { name: 'Off track', color: 'red' }],
    },
    nextUp: ['Next up'], active: ['In progress', 'Review'], wip: { 'In progress': 12, Review: 6 },
    me: 'Ada Park', ownerCeiling: 3,
  },
};

const text = [
  '---', 'title: Fixture Board', 'aliases: [Fixture Board]', 'kanban-plugin: basic', '---', '',
  ...lists.flatMap((l, i) => ['## ' + l, '', ...(l === 'Done' ? ['**Complete**'] : []), ...cards[i], '', '']),
  '%% kanban:settings', '```', JSON.stringify(settings), '```', '%%', '',
].join('\n');

fs.writeFileSync(path.join(here, 'fixture-board.md'), text);

const vault = path.join(SCRATCH, 'vault');
fs.mkdirSync(path.join(vault, '.obsidian'), { recursive: true });
fs.mkdirSync(path.join(vault, 'Canopy', 'Boards'), { recursive: true });
fs.writeFileSync(path.join(vault, BOARD), text);
fs.writeFileSync(path.join(SCRATCH, 'vault.json'), JSON.stringify({ path: vault, defaultBoard: BOARD }));
fs.writeFileSync(path.join(SCRATCH, 'obsidian.json'), JSON.stringify({ vaults: { a: { path: vault, ts: 1, open: true } } }));

const secretsDir = path.join(SCRATCH, 'secrets');
const server = createServer({
  dataDir: path.join(SCRATCH, 'events'), sessionsDir: path.join(SCRATCH, 'sessions'), secretsDir,
  auth: createAuth(secretsDir),
  vault: createVault({ configFile: path.join(SCRATCH, 'vault.json'), obsidianConfig: path.join(SCRATCH, 'obsidian.json') }),
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`fixture board server: http://127.0.0.1:${PORT}/?view=board  pid ${process.pid}`);
  console.log(`stop it with: taskkill /PID ${process.pid} /F   (data: ${SCRATCH})`);
});
