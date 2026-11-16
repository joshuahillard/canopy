import { useCallback, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Button, GlassOverlay } from '../ui';
import { MODELS } from '../models';
import { listRemoteAgents, startRemoteAgent, type RemoteAgents } from './api';
import { formatRunAt } from './model';

export function CloudAgents({ projectName }: { projectName: (cwd: string) => string }) {
  const [data, setData] = useState<RemoteAgents | null>(null);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState<string | null>(null);
  const [startError, setStartError] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await listRemoteAgents();
    if (r.ok && r.data) { setData(r.data); setError(''); } else setError(r.error || 'Could not load the cloud agents.');
  }, []);

  useEffect(() => {
    void load();
    const timer = setInterval(load, 15_000);
    return () => clearInterval(timer);
  }, [load]);

  const start = async (id: string) => {
    setStarting(id);
    setStartError('');
    const r = await startRemoteAgent(id);
    if (!r.ok) setStartError(r.error || 'Could not start the agent.');
    setStarting(null);
    await load();
  };

  if (!data) return <p role={error ? 'alert' : undefined} className="p-6 text-[length:var(--fs-meta)] text-text-3">{error || 'Loading cloud agents...'}</p>;
  const { account, agents } = data;
  const pending = confirmId ? agents.find((a) => a.id === confirmId) : null;
  const alert = (text: string) => <div role="alert" className="pv-row text-[length:var(--fs-meta)] text-[var(--stale)]">{text}</div>;

  return (
    <div className="flex h-full flex-col gap-4 overflow-y-auto p-6">
      <div className="pv-card">
        <div className="pv-row">
          <div className="min-w-0" title={account.configDir ?? undefined}>
            <div className="text-[length:var(--fs-body)] text-text">Login</div>
            <div className="truncate text-[length:var(--fs-meta)] text-text-2">{account.email ?? 'Not signed in'}</div>
          </div>
          <span className={`text-[length:var(--fs-meta)] ${account.ok ? 'text-text-2' : 'text-[var(--stale)]'}`}>{account.ok ? 'Login verified' : 'Starts are blocked'}</span>
        </div>
        {!account.ok && account.error && alert(account.error)}
        {account.ok && startError && alert(startError)}
      </div>
      <div className="pv-card">
        {agents.map((a) => (
          <div key={a.id} className="pv-row">
            <div className="min-w-0">
              <div className="truncate text-[length:var(--fs-body)] font-semibold text-text">{a.name}</div>
              <div className="truncate text-[length:var(--fs-meta)] text-text-2">
                {[projectName(a.cwd), MODELS.find((m) => m.id === a.model)?.label ?? a.model, `${a.effort} effort`,
                  ...(a.lastRun ? [`Last run by ${a.lastRun.account}, ${formatRunAt(a.lastRun.startedAt)}`] : [])].join(' · ')}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {a.lastRun?.url && <a href={a.lastRun.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[length:var(--fs-meta)] text-text-2 hover:text-text"><ExternalLink size={12} aria-hidden />Open on claude.ai</a>}
              <Button disabled={!account.ok || starting === a.id} onClick={() => setConfirmId(a.id)}>{starting === a.id ? 'Starting...' : 'Start'}</Button>
            </div>
          </div>
        ))}
      </div>
      {pending && (
        <GlassOverlay open onClose={() => setConfirmId(null)} label="Start cloud agent">
          <div className="flex max-w-md flex-col gap-4 p-6 text-text">
            <h2 className="text-[length:var(--fs-title)] font-semibold">Start {pending.name}?</h2>
            <p className="text-[length:var(--fs-body)] text-text-2">This launches a cloud agent on the provider's paid cloud using {account.email ?? 'your signed-in account'}.</p>
            <div className="flex justify-end gap-2">
              <Button onClick={() => setConfirmId(null)}>Cancel</Button>
              <Button variant="primary" onClick={() => { setConfirmId(null); void start(pending.id); }}>Start</Button>
            </div>
          </div>
        </GlassOverlay>
      )}
    </div>
  );
}
