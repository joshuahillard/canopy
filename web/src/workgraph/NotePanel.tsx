import { useEffect, useRef } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, BellOff, Check, ExternalLink, FolderOpen, Link2, MessageSquare, MoreHorizontal, X } from 'lucide-react';
import { Button, IconButton, Menu } from '../ui';
import { ageLabel, attnOf, type NoteActions } from './actions';
import { WINDOW_DAYS, varFor, type GraphModel } from './model';
import { activeDays, focusLists, type CommitRow } from './FocusPanel';

const PANEL_CAP = 50;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const SNOOZE = [{ value: '1', label: '1 day' }, { value: '7', label: '7 days' }, { value: '30', label: '30 days' }];

/** Open, Reveal, Copy link, Ask agent and Snooze for one note path; shared by the note panel and the attention list. */
const MORE = [
  { value: 'reveal', label: 'Reveal in Finder' }, { value: 'copy', label: 'Copy link' }, { value: 'ask', label: 'Ask agent about this' },
  { value: '1', label: 'Snooze 1 day' }, { value: '7', label: 'Snooze 7 days' }, { value: '30', label: 'Snooze 30 days' },
];

export function ActionButtons({ path, actions, compact = false }: { path: string; actions: NoteActions; compact?: boolean }) {
  const copied = actions.copied === path;
  if (compact) {
    const pick = (v: string) => (v === 'reveal' ? void actions.reveal(path) : v === 'copy' ? void actions.copyLink(path) : v === 'ask' ? actions.ask(path) : void actions.snooze(path, Number(v)));
    return (
      <div className="np-actions" role="group" aria-label="Note actions">
        <Button icon={ExternalLink} onClick={() => actions.open(path)}>Open</Button>
        <Menu label="More actions" title="More actions" iconOnly trigger={<MoreHorizontal size={16} />} entries={MORE} onSelect={pick} />
      </div>
    );
  }
  return (
    <div className="np-actions" role="group" aria-label="Note actions">
      <IconButton icon={ExternalLink} label="Open in Obsidian" onClick={() => actions.open(path)} />
      <IconButton icon={FolderOpen} label="Reveal in Finder" onClick={() => void actions.reveal(path)} />
      <IconButton icon={copied ? Check : Link2} label={copied ? 'Copied' : 'Copy link'} onClick={() => void actions.copyLink(path)} />
      <IconButton icon={MessageSquare} label="Ask agent about this" onClick={() => actions.ask(path)} />
      <Menu label="Snooze" title="Snooze" iconOnly trigger={<BellOff size={16} />} entries={SNOOZE} onSelect={(v) => void actions.snooze(path, Number(v))} />
    </div>
  );
}

/** Notes i links to and notes linking to i, each by degree descending, at most PANEL_CAP. */
export function panelRows(m: GraphModel, i: number): { links: number[]; backlinks: number[] } {
  const top = (l: number[] | undefined) => [...(l ?? [])].sort((a, b) => m.degree[b] - m.degree[a] || a - b).slice(0, PANEL_CAP);
  return { links: top(m.out[i]), backlinks: top(m.inn[i]) };
}

export interface NotePanelProps {
  model: GraphModel; commits: Record<string, CommitRow[]>; note: number; day: number | null;
  trail: number[]; canBack: boolean; canForward: boolean;
  actions: NoteActions;
  onBack(): void; onForward(): void; onHop(i: number): void; onClose(): void;
  /** Keyboard row index into [...links, ...backlinks], -1 for none. */
  active: number;
  onActive(k: number): void;
  systemsLabel?: string | null; onSystems?(): void;
}

export function NotePanel(p: NotePanelProps) {
  const { model, note } = p;
  const node = model.nodes[note];
  const attn = attnOf(model, note);
  const activeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { activeRef.current?.scrollIntoView?.({ block: 'nearest' }); }, [p.active]);
  if (!node) return null;
  const rows = panelRows(model, note);
  const lists = focusLists(model, note);
  const days = activeDays(model, note, p.day ?? model.days - 1);
  const stats = [['Outputs', lists.outputCount], ['Tickets', lists.ticketCount], ['Meetings', lists.meetingCount], ['Commits', (p.commits[String(note)] ?? []).length]] as const;
  const section = (label: string, total: number, list: number[], offset: number) => (
    <section className="np-sect">
      <h4>{label}<em>{total}</em></h4>
      <div role="listbox" aria-label={label}>
        {list.map((j, n) => {
          const k = offset + n;
          const on = k === p.active;
          return (
            <button key={j} ref={on ? activeRef : undefined} type="button" role="option" aria-selected={on} className="st-row np-row"
              onClick={() => p.onHop(j)} onMouseEnter={() => p.onActive(k)}>
              <i className="np-dot" style={{ background: `var(${varFor(model.nodes[j].kind)})` }} aria-hidden />
              <span className="np-row-t">{model.nodes[j].title}</span>
              <span className="np-row-m">{model.nodes[j].kind}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
  return (
    <aside className="np cg-glass" aria-label={`Note: ${node.title}`}>
      <header className="np-head">
        <div className="np-who">
          <i className="np-dot np-dot-lg" style={{ background: `var(${varFor(node.kind)})` }} aria-hidden />
          <div className="np-who-text">
            <div className="np-name" title={node.title}>{node.title}</div>
            <div className="np-kind">{cap(node.kind)} · active {days} of the last {WINDOW_DAYS} days</div>
          </div>
        </div>
        <div className="np-bar">
          <IconButton icon={ArrowLeft} label="Back" disabled={!p.canBack} onClick={p.onBack} />
          <IconButton icon={ArrowRight} label="Forward" disabled={!p.canForward} onClick={p.onForward} />
          <IconButton className="np-close" icon={X} label="Close note" onClick={p.onClose} />
        </div>
        <ActionButtons path={node.path} actions={p.actions} />
        {attn && (
          <div className="np-attn" role="note">
            <AlertTriangle size={16} aria-hidden />
            <span><b>{attn.why}</b>{attn.since && <em>since {attn.since}{ageLabel(attn.since) ? `, ${ageLabel(attn.since)}` : ''}</em>}</span>
          </div>
        )}
        {p.trail.length > 1 && (
          <nav className="np-crumbs" aria-label="Trail">
            {p.trail.map((j, n) => (
              <button key={`${j}-${n}`} type="button" className="np-crumb" title={model.nodes[j].title}
                aria-current={n === p.trail.length - 1 ? 'page' : undefined} onClick={() => p.onHop(j)}>{model.nodes[j].title}</button>
            ))}
          </nav>
        )}
        {p.systemsLabel && (
          <button type="button" className="st-row np-systems" onClick={p.onSystems}>
            <span>Show in Systems</span><span className="np-row-m">{p.systemsLabel}</span>
          </button>
        )}
      </header>
      <div className="np-body">
        <div className="np-stats">
          {stats.map(([label, n]) => <div key={label} className="np-stat"><b>{n}</b><span>{label}</span></div>)}
        </div>
        {section('Links', model.out[note]?.length ?? 0, rows.links, 0)}
        {section('Backlinks', model.inn[note]?.length ?? 0, rows.backlinks, rows.links.length)}
      </div>
    </aside>
  );
}
