import { Panel } from '../ui';
import { exact, rel, RUN_CELLS, runCells, statusOf, STATUS_LABEL, type Card, type SourceNote, type WmDay, workMemoryNote } from './types';

export const Dot = ({ status }: { status: string }) => <span className={`ifr-dot is-${statusOf(status)}`} aria-hidden />;

/** The newest 14 runs as cells, oldest at the left; until there are 14, a count says how many so far. */
export function Strip({ card }: { card: Card }) {
  const cells = runCells(card);
  const n = cells.length;
  return (
    <span className="ifr-strip" role="img" aria-label={`${n} recent runs, newest at the right`}>
      {cells.map((r, i) => <span key={i} className={`ifr-cell is-${statusOf(r.status)}`} title={`${exact(r.at)}: ${STATUS_LABEL[statusOf(r.status)]}`} />)}
      {n < RUN_CELLS && <span className="ifr-meta">{n === 0 ? 'No runs yet' : `${n} ${n === 1 ? 'run' : 'runs'} so far`}</span>}
    </span>
  );
}

export const lastRunText = (c: Card, now: number) => {
  const s = statusOf(c.status);
  const when = rel(c.lastRunAt, now);
  return s === 'failed' || s === 'late' || s === 'running' || s === 'not-connected' ? `${STATUS_LABEL[s]}${c.lastRunAt ? ` · ${when}` : ''}` : when;
};

/** Last 30 days of Work Memory as one bar per day. */
export function WorkMemory({ days, sources }: { days: WmDay[]; sources: SourceNote[] }) {
  const note = workMemoryNote(sources);
  const max = Math.max(1, ...days.map((d) => d.total));
  const total = days.reduce((s, d) => s + d.total, 0);
  const commits = days.reduce((s, d) => s + d.commits, 0);
  return (
    <Panel glass title="Work Memory" className="ifr-wm" actions={days.length ? <span className="ifr-meta">{total.toLocaleString('en-US')} receipts, {commits.toLocaleString('en-US')} commits, last {days.length} days</span> : undefined}>
      {days.length ? (
        <div className="ifr-bars" role="img" aria-label={`Work Memory receipts per day, last ${days.length} days`}>
          {days.map((d) => (
            <span key={d.date} className="ifr-bar" title={`${d.date}: ${d.total} receipts, ${d.commits} commits, ${d.sessions} sessions`}>
              <span className="ifr-bar-fill" style={{ height: `${Math.max(4, Math.round((d.total / max) * 100))}%` }} />
            </span>
          ))}
        </div>
      ) : <p className="ifr-quiet">{note?.note ?? 'No Work Memory days read. Set your vault folder in Settings > Vault.'}</p>}
    </Panel>
  );
}
