import { useCallback, useEffect, useState } from 'react';
import { Button } from '../ui';
import { MODELS } from '../models';
import { listRemoteAgents, startRemoteAgent, type RemoteAgents } from './api';
import { formatRunAt } from './model';

/** Canopy cloud agents: Remote Control sessions on one fixed login, with that login shown and checked. */
export function CloudAgents({ projectName }: { projectName: (cwd: string) => string }) {
  const [data, setData] = useState<RemoteAgents | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const load = useCallback(async () => {
    const r = await listRemoteAgents();
    if (r.ok && r.data) { setData(r.data); setErr(''); } else setErr(r.error ?? 'Could not load cloud agents');
  }, []);
  useEffect(() => { void load(); const t = setInterval(load, 15_000); return () => clearInterval(t); }, [load]);
  const start = async (id: string) => {
    setBusy(id);
    const r = await startRemoteAgent(id);
    setBusy('');
    if (!r.ok) setErr(r.error ?? 'Start failed');
    await load();
  };

  if (!data) return <p className="text-[length:var(--fs-meta)] text-text-2" role={err ? 'alert' : undefined}>{err || 'Loading cloud agents'}</p>;
  const { account } = data;
  return (
    <div className="space-y-3">
      <div className="pv-card">
        <div className="pv-row">
          <span className="min-w-0">
            <span className="block text-[length:var(--fs-title)] font-semibold text-text">Account</span>
            <span className="block truncate text-[length:var(--fs-meta)] text-text-2" title={account.configDir ?? ''}>{account.email ?? 'Not signed in'}</span>
          </span>
          <span className={`shrink-0 text-[length:var(--fs-meta)] ${account.ok ? 'text-text' : 'text-[var(--stale)]'}`}>{account.ok ? 'Maven AGI login checked' : 'Refusing to start'}</span>
        </div>
        {!account.ok && <div className="pv-row text-[length:var(--fs-meta)] text-text" role="alert">{account.error}</div>}
        {err && account.ok && <div className="pv-row text-[length:var(--fs-meta)] text-text" role="alert">{err}</div>}
      </div>
      <div className="pv-card">
        {data.agents.map((a) => (
          <div key={a.id} className="pv-row">
            <span className="min-w-0">
              <span className="block truncate text-[length:var(--fs-row-title)] font-semibold text-text">{a.name}</span>
              <span className="block truncate text-[length:var(--fs-meta)] text-text-2">
                {projectName(a.cwd)} · {MODELS.find((m) => m.id === a.model)?.label ?? a.model} · {a.effort} effort
                {a.lastRun && <> · {a.lastRun.account} · {formatRunAt(a.lastRun.startedAt)}</>}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-2">
              {a.lastRun?.url && <a className="nk-btn nk-btn-ghost !text-accent-text" href={a.lastRun.url} target="_blank" rel="noreferrer">Open on claude.ai</a>}
              <Button disabled={!account.ok || busy === a.id} onClick={() => void start(a.id)}>{busy === a.id ? 'Starting' : 'Start'}</Button>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
