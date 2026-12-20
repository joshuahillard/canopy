import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ExternalLink, GitBranch, Github, Hand, LoaderCircle, MessageSquare, Clock, X } from 'lucide-react';
import { Button } from '../ui';
import { useCanopies } from '../canopies/api';
import { useProjects } from '../projects/projects';
import { cancelRun, listAllRuns, listRuns, reloadAutomations, useAutomations } from './api';
import { formatRunAt, formatRunDuration, runLink, scopeRuns, statusWord, type Run } from './model';

type Tone = ReturnType<typeof statusWord>['tone'];
const TONE: Record<Tone, string> = {
  ok: 'border-[var(--accent-text)] text-text',
  live: 'border-accent-text text-accent-text',
  quiet: 'border-border text-text-2',
  none: 'border-border text-text-2',
  warn: 'border-[var(--amber)] text-text',
  bad: 'border-[var(--stale)] text-[var(--stale)]',
};
const ACTIVE = new Set<Run['status']>(['pending', 'running', 'waiting']);
const wideCols = 'grid-cols-[10rem_minmax(0,1fr)_9.5rem_8rem_3.5rem]';
const narrowCols = 'grid-cols-[minmax(0,1fr)_9.5rem_8rem_3.5rem]';

function StatusPill({ run }: { run: Run }) {
  const s = statusWord(run);
  return (
    <span className={`inline-flex w-fit items-center gap-1 whitespace-nowrap rounded-full border px-2 text-[length:var(--fs-chip)] ${TONE[s.tone]}`}>
      {run.status === 'running' && <LoaderCircle size={11} className="animate-spin" aria-hidden />}
      {s.word}
    </span>
  );
}

const triggerText = (run: Run) => (run.trigger === 'manual' ? 'Manual' : run.trigger === 'event' ? (run.source?.title ? `Event: ${run.source.title}` : 'Event') : 'Scheduled');

function Row({ run, named, onOpenChat, onCancel }: { run: Run; named: boolean; onOpenChat: (key: string) => void; onCancel: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const Mark = run.trigger === 'manual' ? Hand : run.source ? Github : Clock;
  const link = runLink(run);
  const active = ACTIVE.has(run.status);
  const summary = run.skipped ? 'Nothing to report.' : (run.summary ?? '').trim();
  const error = (run.error ?? '').trim();
  const showError = Boolean(error) && !summary.includes(error);
  const long = summary.length > 160 || summary.split('\n').length > 2;
  return (
    <div className={`grid ${named ? wideCols : narrowCols} items-start gap-3 border-b border-border px-4 py-2.5 text-[length:var(--fs-body)] text-text last:border-b-0`}>
      {named && <span className="min-w-0 break-words font-medium">{run.automationName ?? run.automationId}</span>}
      <div className="min-w-0">
        <div className="flex items-center gap-2"><Mark size={13} aria-hidden className="shrink-0 text-text-2" /><span>{triggerText(run)}</span></div>
        {showError && <p className="mt-1 break-words text-[length:var(--fs-meta)] text-[var(--stale)]">{error}</p>}
        {summary && <p className={`mt-1 whitespace-pre-wrap break-words text-[length:var(--fs-meta)] text-text ${open || !long ? '' : 'line-clamp-2'}`}>{summary}</p>}
        {(run.branch || run.kept) && (
          <p className="mt-1 flex flex-wrap items-center gap-x-3 text-[length:var(--fs-meta)] text-text-2">
            {run.branch && <span className="inline-flex items-center gap-1 break-all"><GitBranch size={12} aria-hidden />{run.branch}</span>}
            {run.kept && <span>Worktree kept</span>}
          </p>
        )}
        {(long || link || active) && (
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[length:var(--fs-meta)] text-text-2">
            {long && <Button variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Show less' : 'Show all'}</Button>}
            {link?.kind === 'url' && <a href={link.href} target="_blank" rel="noreferrer" title={run.account} className="inline-flex shrink-0 items-center gap-1 hover:text-text"><ExternalLink size={12} aria-hidden />Open</a>}
            {link?.kind === 'chat' && <Button variant="ghost" icon={MessageSquare} onClick={() => { const key = new URLSearchParams(link.href).get('chat'); if (key) onOpenChat(key); }}>Open</Button>}
            {active && <Button variant="ghost" icon={X} onClick={() => onCancel(run.id)}>Cancel</Button>}
          </div>
        )}
      </div>
      <span className="text-text-2">{formatRunAt(run.startedAt)}</span>
      <StatusPill run={run} />
      <span className="text-right tabular-nums text-text-2">{formatRunDuration(run)}</span>
    </div>
  );
}

export function RunHistory({ automationId, failedOnly, canopy, onOpenChat }: { automationId?: string; failedOnly?: boolean; canopy?: string | null; onOpenChat: (key: string) => void }) {
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [error, setError] = useState('');
  const store = useAutomations();
  const [canopies] = useCanopies();
  const projects = useProjects();
  // The shared store polls the automations; a new last run means the run list changed.
  const stamp = (store?.automations ?? []).map((a) => `${a.id}:${a.lastRun?.id ?? ''}:${a.lastRun?.status ?? ''}`).join('|');

  const seq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++seq.current;
    const r = await (automationId ? listRuns(automationId) : listAllRuns(failedOnly ? 200 : 100));
    if (seq.current !== mine) return;
    if (r.ok && r.data) { setRuns(r.data.runs); setError(''); } else setError(r.error || 'Could not load the runs.');
  }, [automationId, failedOnly]);

  useEffect(() => { setRuns(null); setError(''); }, [automationId, failedOnly, canopy]);
  useEffect(() => { void load(); }, [load, stamp]);

  const cancel = async (id: string) => {
    const r = await cancelRun(id);
    if (r.ok) { void load(); reloadAutomations(); } else setError(r.error || 'Could not cancel the run.');
  };

  const scoped = useMemo(() => {
    if (!runs) return null;
    if (automationId || !canopy) return runs;
    const folderOf = (pid: string) => projects.projects.find((p) => p.id === pid)?.folder ?? undefined;
    return scopeRuns(runs, store?.automations ?? [], canopy, canopies?.canopies ?? [], folderOf);
  }, [runs, automationId, canopy, store, canopies, projects.projects]);

  if (error) return <p role="alert" className="text-[length:var(--fs-meta)] text-[var(--stale)]">{error}</p>;
  if (!scoped) return <p className="text-[length:var(--fs-meta)] text-text-2">Loading runs...</p>;
  const shown = failedOnly ? scoped.filter((r) => r.status === 'failed' || r.status === 'attention') : scoped;
  if (!shown.length) {
    return <div className="glass rounded-[var(--r-card)] border border-border px-4 py-10 text-center text-[length:var(--fs-body)] text-text">{failedOnly ? 'No failed runs.' : automationId ? 'No runs for this season yet.' : 'No season has run yet.'}</div>;
  }
  const named = !automationId;
  return (
    <>
    {failedOnly && <h2 className="mb-3 text-[length:var(--fs-title)] text-text">Failed runs</h2>}
    <div className="glass overflow-hidden rounded-[var(--r-card)] border border-border">
      <div className={`grid ${named ? wideCols : narrowCols} gap-3 border-b border-border px-4 py-2 text-[length:var(--fs-meta)] text-text-2`}>
        {named && <span>Season</span>}<span>Trigger and result</span><span>Started</span><span>Status</span><span className="text-right">Time</span>
      </div>
      {shown.slice(0, 100).map((r) => <Row key={r.id} run={r} named={named} onOpenChat={onOpenChat} onCancel={cancel} />)}
    </div>
    </>
  );
}
