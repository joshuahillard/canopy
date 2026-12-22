// Synthetic /api/cloud-fleet payload for the Cloud agents page: five crews, sixteen agents, seven needs, a week of runs.
const DAY = 86_400_000;
const today = (h, m = 0) => { const d = new Date(); d.setHours(h, m, 0, 0); return d.getTime(); };

const CREWS = [
  ['your-day', 'Your day', 'var(--cc-3)', [['morning-agenda', 'weekdays 7:30', 'wait', 1], ['one-on-one-owed', 'daily 13:35', 'ok', 0], ['work-memory-sweep', 'daily 13:40', 'ok', 0], ['forge-pod-agenda', 'tue,thu 8:00', 'soon', 0]]],
  ['solutions-board', 'Solutions board', 'var(--cc-1)', [['board-hygiene-audit', 'daily 13:30', 'wait', 4], ['board-hygiene', 'daily 13:30', 'ok', 0], ['ced-reconcile', 'daily 13:30', 'ok', 0], ['dell-alignment', 'weekdays 8:00', 'soon', 0]]],
  ['support', 'Support and asks', 'var(--cc-4)', [['inbound-asks', 'hourly 8-18 weekdays', 'ok', 0], ['fde-digest', 'weekdays 8:30', 'soon', 0], ['linear-watch', 'every 2h 8-18 weekdays', 'soon', 0]]],
  ['releases', 'Releases', 'var(--cc-7)', [['eow-release-notes', 'fri 13:30', 'wait', 2], ['product-release-digest', 'fri 13:30', 'ok', 0]]],
  ['harness', 'Harness', 'var(--cc-5)', [['cloud-health-check', 'hourly 6-21', 'busy', 0], ['env-check', 'once', 'ok', 0], ['vault-tests', 'daily 6:00', 'soon', 0]]],
];
const title = (id) => id.split('-').map((w, i) => (i ? w : w[0].toUpperCase() + w.slice(1))).join(' ');

export function cloudFixture() {
  const agents = [], runs = [], crews = [];
  for (const [cid, name, color, list] of CREWS) {
    crews.push({ id: cid, name, color, agents: list.map((a) => a[0]) });
    list.forEach(([id, cadence, status, needs], i) => {
      const ran = status !== 'soon';
      const days = ran ? [1, 1, 1, 1, 1, 0, 1] : [0, 0, 0, 0, 0, 0, 0];
      const lastAt = ran ? today(13, 30 + i * 2) : null;
      if (ran) for (let d = 0; d < 7; d++) if (days[d]) runs.push({ agent: id, at: lastAt - (6 - d) * DAY, subject: `${title(id)} run`, retry: d === 6 && id === 'board-hygiene-audit', files: [`20 Outputs/Cloud/${id}/report.md`, ...(id === 'morning-agenda' ? ['20 Outputs/Daily Agenda/Daily-Agenda.md'] : [])] });
      agents.push({ id, name: title(id), crew: cid, cadence, status, lastAt, nextAt: Date.now() + (i + 1) * 3_600_000, needs, summary: ran ? `${title(id)} wrote its report.` : 'Starts Monday.', report: ran ? `20 Outputs/Cloud/${id}/report.md` : null, runs7: days.reduce((a, b) => a + b, 0), expected7: cadence.startsWith('fri') || cadence === 'once' ? 1 : 7, days, retries: id === 'board-hygiene-audit' ? 1 : 0, failures: id === 'morning-agenda' ? 1 : 0 });
    });
  }
  runs.sort((a, b) => b.at - a.at);
  const need = (id, task, crew, kind, text, severity) => ({ id, title: text, kind, crew, agent: title(task), context: '', due: null, report: `20 Outputs/Cloud/${task}/report.md`, severity });
  const needs = [
    need('b1', 'board-hygiene-audit', 'solutions-board', 'approval', 'Approval batch 1: move 5 complete-status cards out of Active to Done', 'high'),
    need('b2', 'board-hygiene-audit', 'solutions-board', 'approval', 'Approval batch 2: name new owners for cards held only by departed people', 'high'),
    need('b3', 'board-hygiene-audit', 'solutions-board', 'approval', 'Approval batch 3: move rows B1 to B15 to Backlog', 'high'),
    need('b4', 'board-hygiene-audit', 'solutions-board', 'approval', 'Approval batch 4: promote B16 to B18 and create a Triage card', 'high'),
    need('r1', 'eow-release-notes', 'releases', 'decision', 'Send the release notes to the Doc as drafted, or rerun once Drive is connected', 'high'),
    need('r2', 'eow-release-notes', 'releases', 'gap', 'Accept the hand humanizer pass, or wait for the voice profile in the cloud', 'med'),
    need('m1', 'morning-agenda', 'your-day', 'harness', 'Drive is not connected in the cloud, so the huddle notes doc was skipped', 'low'),
  ];
  const problems = [
    { agent: 'morning-agenda', at: today(12, 45), kind: 'harness', line: 'Google Drive connector is not in this run.' },
    { agent: 'fde-digest', at: Date.now() - 5 * DAY, kind: 'gap', line: 'gap on Monday, found by cloud-health-check' },
  ];
  const outputs = [{ path: '20 Outputs/Daily Agenda/Daily-Agenda.md', agent: 'morning-agenda', at: today(12, 45) }];
  const handled = [
    { key: 'source:codex', label: 'Codex cloud tasks', state: 'fixed', at: today(12, 50), line: 'Retried 2 times, fixed' },
    { key: 'source:cursor', label: 'Cursor cloud agents', state: 'needs-josh', at: today(12, 40), line: 'Needs you: Needs a sign-in, key or permission from you' },
  ];
  return { generatedAt: Date.now(), vault: '/tmp/vault', ok: true, crews, agents, needs, runs, problems, outputs, handled };
}
