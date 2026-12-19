import { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, Github, Hand, LoaderCircle, MessageSquare, Clock, X } from 'lucide-react';
import { liveKey } from '../api';
import { Button } from '../ui';
import { cancelRun, listAllRuns, listRuns } from './api';
import { formatRunAt, formatRunDuration, runChatShown, runStatus, runTriggerLabel, type Run, type RunStatusView } from './model';

const TONE: Record<RunStatusView, string> = {
  pending: 'border-accent-text text-accent-text',
  running: 'border-accent-text text-accent-text',
  waiting: 'border-accent-text text-accent-text',
  succeeded: 'border-[var(--border-strong,var(--border))] text-text',
  failed: 'border-[var(--stale)] text-[var(--stale)]',
  skipped: 'border-border text-text-2',
  cancelled: 'border-border text-text-2',
};
const ACTIVE = new Set<RunStatusView>(['pending', 'running', 'waiting']);
const COLUMNS = 'grid grid-cols-[minmax(0,1fr)_9.5rem_6.75rem_3.5rem] items-start gap-3';

function StatusPill({ status }: { status: RunStatusView }) {
  return (
    <span className={`inline-flex w-fit items-center gap-1 rounded-full border px-2 text-[length:var(--fs-chip)] ${TONE[status]}`}>
      {status === 'running' && <LoaderCircle size={11} className="animate-spin" aria-hidden />}
      {status[0].toUpperCase() + status.slice(1)}
    </span>
  );
}

function Row({ run, onOpenChat, onCancel }: { run: Run; onOpenChat: (key: string) => void; onCancel: (id: string) => void }) {
  const status = runStatus(run);
  const Mark = run.trigger === 'manual' ? Hand : run.source ? Github : Clock;
  const detail = run.error || (run.skipped ? 'Nothing to report.' : run.summary);
  const chat = runChatShown(run);
  const active = ACTIVE.has(status);
  return (
    <div className={`${COLUMNS} border-b border-border px-4 py-2.5 text-[length:var(--fs-body)] text-text last:border-b-0`}>
      <div className="min-w-0">
        <div className="flex items-center gap-2"><Mark size={13} aria-hidden className="shrink-0 text-text-2" /><span className="truncate">{runTriggerLabel(run)}</span></div>
        {(detail || run.url || chat || active) && (
          <div className="mt-1 flex min-w-0 items-center gap-2 text-[length:var(--fs-meta)] text-text-2">
            {detail && <span className="min-w-0 truncate" title={detail}>{detail}</span>}
            {run.url && <a href={run.url} target="_blank" rel="noreferrer" title={run.account} className="inline-flex shrink-0 items-center gap-1 hover:text-text"><ExternalLink size={12} aria-hidden />Open</a>}
            {chat && <Button variant="ghost" icon={MessageSquare} onClick={() => onOpenChat(liveKey(run.sessionId!))}>Open chat</Button>}
            {active && <Button variant="ghost" icon={X} onClick={() => onCancel(run.id)}>Cancel</Button>}
          </div>
        )}
      </div>
      <span className="text-text-2">{formatRunAt(run.startedAt)}</span>
      <StatusPill status={status} />
      <span className="text-right tabular-nums text-text-2">{formatRunDuration(run)}</span>
    </div>
  );
}

export function RunHistory({ automationId, failedOnly, onOpenChat }: { automationId?: string; failedOnly?: boolean; onOpenChat: (key: string) => void }) {
  const [runs, setRuns] = useState<Run[] | null>(null);
  const [error, setError] = useState('');

  // Only the newest load may set state. A slow load is not restarted by the timer, so it can finish.
  const seq = useRef(0);
  const busy = useRef(false);
  const load = useCallback(async () => {
    const mine = ++seq.current;
    busy.current = true;
    const r = await (automationId ? listRuns(automationId) : listAllRuns(failedOnly ? 200 : 50));
    if (seq.current !== mine) return;
    busy.current = false;
    if (r.ok && r.data) { setRuns(r.data.runs); setError(''); } else setError(r.error || 'Could not load the runs.');
  }, [automationId, failedOnly]);

  useEffect(() => {
    setRuns(null);
    setError('');
    void load();
    const timer = setInterval(() => { if (!busy.current) void load(); }, 10_000);
    return () => clearInterval(timer);
  }, [load]);

  const cancel = async (id: string) => {
    const r = await cancelRun(id);
    if (r.ok) void load(); else setError(r.error || 'Could not cancel the run.');
  };

  if (error) return <p role="alert" className="text-[length:var(--fs-meta)] text-[var(--stale)]">{error}</p>;
  if (!runs) return <p className="text-[length:var(--fs-meta)] text-text-3">Loading runs...</p>;
  const shown = failedOnly ? runs.filter((r) => runStatus(r) === 'failed') : runs;
  if (!shown.length) {
    return <div className="glass rounded-[var(--r-card)] border border-border px-4 py-10 text-center text-[length:var(--fs-body)] text-text-2">{failedOnly ? 'No failed runs.' : automationId ? 'No runs for this automation yet.' : 'No automation has run yet.'}</div>;
  }
  return (
    <>
    {failedOnly && <h2 className="mb-3 text-[length:var(--fs-title)] text-text">Failed runs</h2>}
    <div className="glass overflow-hidden rounded-[var(--r-card)] border border-border">
      <div className={`${COLUMNS} border-b border-border px-4 py-2 text-[length:var(--fs-meta)] text-text-2`}>
        <span>Trigger</span><span>Started</span><span>Status</span><span className="text-right">Time</span>
      </div>
      {shown.slice(0, 100).map((r) => <Row key={r.id} run={r} onOpenChat={onOpenChat} onCancel={cancel} />)}
    </div>
    </>
  );
}
