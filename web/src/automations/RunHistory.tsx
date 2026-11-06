import { useCallback, useEffect, useState } from 'react';
import { LoaderCircle, Clock, Github, Hand } from 'lucide-react';
import { liveKey } from '../api';
import { Button } from '../ui';
import { cancelRun, listAllRuns, listRuns } from './api';
import { formatRunAt, formatRunDuration, runChatShown, runStatus, runTriggerLabel, type Run, type RunStatusView } from './model';

const GRID = 'grid grid-cols-[minmax(0,1.4fr)_9.5rem_6.75rem_3.5rem] items-center gap-4 px-4';
const LABEL: Record<RunStatusView, string> = {
  pending: 'Pending', running: 'Running', waiting: 'Waiting', succeeded: 'Succeeded', failed: 'Failed', skipped: 'Skipped', cancelled: 'Cancelled',
};
const TONE: Record<RunStatusView, string> = {
  pending: 'text-accent-text border-accent-text', running: 'text-accent-text border-accent-text', waiting: 'text-accent-text border-accent-text',
  succeeded: 'text-text border-border-strong', failed: 'text-[var(--stale)] border-[var(--stale)]',
  skipped: 'text-text-2 border-border', cancelled: 'text-text-2 border-border',
};
const ACTIVE: RunStatusView[] = ['pending', 'running', 'waiting'];

function StatusPill({ status }: { status: RunStatusView }) {
  return (
    <span className={`inline-flex h-5 max-w-full items-center gap-1 rounded-full border px-2 text-[length:var(--fs-chip)] font-medium ${TONE[status]}`}>
      {status === 'running' && <LoaderCircle size={11} className="shrink-0 animate-spin" aria-hidden />}
      {LABEL[status]}
    </span>
  );
}

function TriggerMark({ run }: { run: Run }) {
  const Icon = run.trigger === 'manual' ? Hand : run.source ? Github : Clock;
  return <Icon size={14} className="shrink-0 text-text-3" aria-hidden />;
}

export function RunHistory({ automationId, onOpenChat }: { automationId?: string; onOpenChat: (key: string) => void }) {
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    const r = await (automationId ? listRuns(automationId) : listAllRuns());
    if (r.ok) { setRuns(r.data?.runs ?? []); setErr(''); } else setErr(r.error ?? 'Could not load runs');
  }, [automationId]);
  useEffect(() => { setRuns(null); void load(); const t = setInterval(load, 10_000); return () => clearInterval(t); }, [load]);

  if (err) return <p className="text-[length:var(--fs-meta)] text-text" role="alert">{err}</p>;
  if (!runs) return <p className="text-[length:var(--fs-meta)] text-text-2">Loading runs</p>;
  if (!runs.length) {
    return <div className="glass rounded-[var(--r-card)] px-4 py-16 text-center text-[length:var(--fs-meta)] text-text-2">
      {automationId ? 'This automation has not run yet.' : 'No automation runs yet.'}
    </div>;
  }
  return (
    <div className="glass overflow-hidden rounded-[var(--r-card)]">
      <div className={`${GRID} h-10 text-[length:var(--fs-meta)] text-text-2`}>
        <span>Trigger</span><span>Started</span><span>Status</span><span className="text-right">Duration</span>
      </div>
      <ul className="divide-y divide-[var(--border)] border-t border-border">
        {runs.slice(0, 100).map((r) => {
          const status = runStatus(r);
          const active = ACTIVE.includes(status);
          const detail = r.error ?? (r.skipped ? 'Nothing to report' : r.summary);
          return (
            <li key={r.id} className={`${GRID} min-h-11 py-1 text-[length:var(--fs-body)]`}>
              <span className="flex min-w-0 flex-col">
                <span className="flex min-w-0 items-center gap-2 text-text"><TriggerMark run={r} /><span className="min-w-0 truncate">{runTriggerLabel(r)}</span></span>
                {(detail || runChatShown(r) || r.url || active) && (
                  <span className="flex min-w-0 items-center gap-3 pl-[var(--icon-col)] text-[length:var(--fs-meta)] text-text-2">
                    {detail && <span className="min-w-0 truncate" title={detail}>{detail}</span>}
                    {r.url && <a className="nk-btn nk-btn-ghost shrink-0 !text-accent-text" href={r.url} target="_blank" rel="noreferrer" title={r.account ?? undefined}>Open on claude.ai</a>}
                    {runChatShown(r) && <Button variant="ghost" className="shrink-0 !text-accent-text" onClick={() => onOpenChat(liveKey(r.sessionId!))}>Open chat</Button>}
                    {active && <Button variant="ghost" className="shrink-0" onClick={() => void cancelRun(r.id).then((c) => (c.ok ? load() : setErr(c.error ?? 'Cancel failed')))}>Cancel</Button>}
                  </span>
                )}
              </span>
              <span className="truncate text-text-2">{formatRunAt(r.startedAt)}</span>
              <span><StatusPill status={status} /></span>
              <span className="text-right tabular-nums text-text-2">{formatRunDuration(r)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
