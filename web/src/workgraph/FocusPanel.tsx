import { X } from 'lucide-react';
import { IconButton } from '../ui';
import { fmtDay } from './Heatmap';
import { WINDOW_DAYS, neighborsOf, varFor, type GraphModel } from './model';

export type CommitRow = [sha: string, day: string, repo: string];

const TICKET_RE = /\b[A-Z]{2,8}-\d+\b/;
const MEETING_RE = /meeting|retro|sync|prep|call/i;
const MAX_ROWS = 6;

export interface FocusRow { idx: number; title: string; meta: string }
export interface FocusLists { outputs: FocusRow[]; tickets: FocusRow[]; meetings: FocusRow[]; outputCount: number; ticketCount: number; meetingCount: number }

/** Days with any activity among the WINDOW_DAYS days ending at dayEnd. */
export function activeDays(m: GraphModel, i: number, dayEnd: number): number {
  const stride = m.days + 1;
  const end = Math.min(m.days - 1, dayEnd);
  let n = 0;
  for (let d = Math.max(0, end - WINDOW_DAYS + 1); d <= end; d++) if (m.prefix[i * stride + d + 1] - m.prefix[i * stride + d] > 0) n++;
  return n;
}

const isTicket = (title: string) => TICKET_RE.test(title);
const isMeeting = (kind: string, title: string, path: string) => kind === 'meeting' || MEETING_RE.test(title) || MEETING_RE.test(path);

export function focusLists(m: GraphModel, i: number): FocusLists {
  const rows = (pick: (n: GraphModel['nodes'][number]) => boolean, meta: (n: GraphModel['nodes'][number], j: number) => string) => {
    const all = Array.from(neighborsOf(m, i)).filter((j) => pick(m.nodes[j]));
    all.sort((a, b) => m.n14[b] - m.n14[a] || m.nodes[a].title.localeCompare(m.nodes[b].title));
    return { count: all.length, rows: all.slice(0, MAX_ROWS).map((j) => ({ idx: j, title: m.nodes[j].title, meta: meta(m.nodes[j], j) })) };
  };
  const o = rows((n) => n.kind === 'output', (_n, j) => (m.n14[j] > 0 ? `${m.n14[j]} in 14d` : ''));
  const t = rows((n) => isTicket(n.title), (n) => TICKET_RE.exec(n.title)?.[0] ?? '');
  const g = rows((n) => !isTicket(n.title) && isMeeting(n.kind, n.title, n.path), () => '');
  return { outputs: o.rows, tickets: t.rows, meetings: g.rows, outputCount: o.count, ticketCount: t.count, meetingCount: g.count };
}

function Section({ label, count, children }: { label: string; count: number; children: React.ReactNode }) {
  if (!count) return null;
  return (
    <section className="wg-sect">
      <h4>{label}<em>{count}</em></h4>
      {children}
    </section>
  );
}

export interface FocusPanelProps { model: GraphModel; commits: Record<string, CommitRow[]>; focus: number; day: number | null; onFocus: (i: number | null) => void }

export function FocusPanel({ model, commits, focus, day, onFocus }: FocusPanelProps) {
  const node = model.nodes[focus];
  if (!node) return null;
  const lists = focusLists(model, focus);
  const cm = commits[String(focus)] ?? [];
  const active = activeDays(model, focus, day ?? model.days - 1);
  const kind = node.kind.charAt(0).toUpperCase() + node.kind.slice(1);
  const link = (r: FocusRow) => (
    <button key={r.idx} type="button" className="st-row wg-row" onClick={() => onFocus(r.idx)}>
      <span className="wg-row-t">{r.title}</span>
      {r.meta && <span className="wg-row-m">{r.meta}</span>}
    </button>
  );
  return (
    <aside className="wg-focus cg-glass" aria-label={`Focus: ${node.title}`}>
      <div className="wg-who">
        <i className="wg-dot" style={{ background: `var(${varFor(node.kind)})` }} aria-hidden />
        <div className="wg-who-text">
          <div className="wg-name" title={node.title}>{node.title}</div>
          <div className="wg-kind">{kind} · active {active} of the last {WINDOW_DAYS} days</div>
        </div>
        <IconButton icon={X} label="Clear focus" onClick={() => onFocus(null)} />
      </div>
      <div className="wg-counts">
        {([['Outputs', lists.outputCount], ['Tickets', lists.ticketCount], ['Meetings', lists.meetingCount], ['Commits', cm.length]] as const).map(([label, n]) => (
          <div key={label} className="wg-count"><b>{n}</b><span>{label}</span></div>
        ))}
      </div>
      <div className="wg-focus-body">
        <Section label="Linked outputs" count={lists.outputCount}>{lists.outputs.map(link)}</Section>
        <Section label="Tickets" count={lists.ticketCount}>{lists.tickets.map(link)}</Section>
        <Section label="Meetings" count={lists.meetingCount}>{lists.meetings.map(link)}</Section>
        <Section label="Commits" count={cm.length}>
          {cm.slice(0, MAX_ROWS).map(([sha, d, repo]) => (
            <div key={sha} className="st-row wg-row">
              <span className="wg-row-t">{repo || sha}</span>
              <span className="wg-row-m">{sha} · {fmtDay(d)}</span>
            </div>
          ))}
        </Section>
      </div>
    </aside>
  );
}
