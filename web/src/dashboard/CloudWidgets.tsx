import { useMemo } from 'react';
import { Donut } from './Donut';
import { usePoll } from '../components/homeParts';
import { Panel } from './UsageWidgets';

type CloudRun = { id: string; name: string; source: string; status: 'running' | 'success' | 'failed' | 'queued' | 'unknown'; startedAt: number | null; durationMs: number | null; url: string | null };
type CloudAgents = { sources: { source: string; label: string; reachable: boolean; note?: string }[]; runs: CloudRun[] };
export type LocalRun = { id: string; name: string; status: string; startedAt: number; durationMs: number };

// The dashboard's series colors, so a theme can recolor this chart like the others.
const COLORS = ['var(--cc-1)', 'var(--cc-4)', 'var(--cc-3)', 'var(--cc-5)', 'var(--cc-7)', 'var(--cc-2)'];
const fmtDur = (ms: number | null) => (ms == null ? '' : ms < 60_000 ? `${Math.round(ms / 1000)}s` : `${Math.round(ms / 60_000)} min`);
const fmtStart = (t: number | null) => (t ? new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');

export function CloudAgentsWidget({ local, localRunning }: { local: LocalRun[]; localRunning: number }) {
  const cloud = usePoll<CloudAgents>('/api/cloud-agents', 30_000, ['runs', 'sources']);
  const runs = useMemo(() => [
    ...local.map(r => ({ ...r, source: 'Local', cloud: false, url: null as string | null, startedAt: r.startedAt as number | null, durationMs: r.durationMs as number | null, status: r.status === 'working' ? 'running' : r.status })),
    ...(cloud?.runs ?? []).map(r => ({ ...r, cloud: true })),
  ].sort((a, b) => (b.startedAt ?? 0) - (a.startedAt ?? 0)), [local, cloud]);
  const sourceLabel = (source: string) => cloud?.sources.find(x => x.source === source)?.label ?? source;
  const bySource = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of runs) counts.set(r.source, (counts.get(r.source) ?? 0) + 1);
    return [...counts].map(([source, value], i) => ({ key: source, label: source === 'Local' ? 'Local' : sourceLabel(source), value, color: source === 'Local' ? COLORS[0] : COLORS[1 + (i % (COLORS.length - 1))] }));
  }, [runs, cloud]);
  const cloudRunning = (cloud?.runs ?? []).filter(r => r.status === 'running').length;
  const cloudCount = cloud?.runs.length ?? 0;
  return (
    <Panel id="dg-cloud-agents" title="Cloud agents">
      {!cloud && !local.length ? <p className="hm-empty">Loading...</p> : (
        <>
          <span className="dg-summary"><span>Running now: <b>{localRunning + cloudRunning}</b></span><span>Local: <b>{local.length}</b></span><span>Cloud: <b>{cloudCount}</b></span></span>
          {runs.length ? (
            <>
              <Donut size={88} format={String} rows={bySource} totalLabel="runs" />
              <ul className="dg-runs" aria-label="Recent agent runs">{runs.slice(0, 6).map(r => (
                <li key={`${r.source}:${r.id}`}>
                  <span className="dg-run-name dg-trunc">{r.url ? <a href={r.url} target="_blank" rel="noreferrer">{r.name}</a> : r.name}</span>
                  <span className="dg-run-meta">{r.cloud ? sourceLabel(r.source) : 'Local'}</span>
                  <span className="dg-run-meta">{r.status}</span>
                  <span className="dg-run-meta dg-num is-time">{[fmtStart(r.startedAt), r.durationMs != null ? fmtDur(r.durationMs) : ''].filter(Boolean).join(' · ')}</span>
                </li>
              ))}</ul>
            </>
          ) : <p className="hm-empty">No agent runs yet</p>}
          {(cloud?.sources ?? []).filter(s => !s.reachable).map(s => <p key={s.source} className="hm-empty" title={s.note}>Not connected: {s.label}</p>)}
        </>
      )}
    </Panel>
  );
}
