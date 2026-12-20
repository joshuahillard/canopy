import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../ui';
import { Field, Hint, Switch, call } from './ui';

interface Inst { id: string; name: string; marketplace?: string; version?: string; enabled: boolean; description?: string }
interface Avail { id: string; name: string; marketplace?: string; description?: string; installs?: number }
interface Data { installed: Inst[]; available: Avail[] }

export function PluginsSection() {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState('');
  const [missing, setMissing] = useState(false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState('');
  const running = useRef(false);

  const load = useCallback(async () => {
    setErr('');
    const r = await call<Data>('api/config/plugins');
    if (r.status === 404) { setMissing(true); setD({ installed: [], available: [] }); return; }
    if (!r.ok || !r.data) { setErr(r.error ?? 'Could not load'); return; }
    setD({ installed: r.data.installed ?? [], available: r.data.available ?? [] });
  }, []);
  useEffect(() => { void load(); }, [load]);

  const act = async (id: string, verb: 'enable' | 'disable' | 'install' | 'update' | 'uninstall') => {
    if (running.current) return;
    running.current = true;
    setBusy(id); setErr('');
    const r = await call<Data>(`api/config/plugins/${encodeURIComponent(id)}/${verb}`, 'POST');
    running.current = false;
    setBusy('');
    if (!r.ok || !r.data) { setErr(r.error ?? 'Action failed'); return; }
    setD({ installed: r.data.installed ?? [], available: r.data.available ?? [] });
  };

  const f = (s: string | undefined) => (s ?? '').toLowerCase().includes(q.toLowerCase());
  const inst = d?.installed.filter((p) => f(p.name) || f(p.description)) ?? [];
  const avail = (d?.available.filter((p) => f(p.name) || f(p.description)) ?? []).sort((a, b) => (b.installs ?? 0) - (a.installs ?? 0));

  if (err && !d) {
    return (
      <div className="st-error">
        <p role="alert" className="text-[length:var(--fs-meta)] text-stale">{err}</p>
        <Button onClick={() => void load()}>Retry</Button>
      </div>
    );
  }

  return (
    <>
      <Hint>Changes apply to new chats.</Hint>
      <input className="st-input" aria-label="Search plugins" placeholder="Search plugins" value={q} onChange={(e) => setQ(e.target.value)} />
      {d === null && <Hint>Loading...</Hint>}
      {missing && <Hint>Not available yet.</Hint>}
      {err && <p role="alert" className="text-[length:var(--fs-meta)] text-stale">{err}</p>}
      {d && !missing && (
        <>
          <Field label="Installed">
            {inst.length === 0 && <Hint>{q ? 'No match.' : 'Nothing installed.'}</Hint>}
            {inst.map((p) => (
              <div key={p.id} className="st-row" aria-busy={busy === p.id}>
                <div className="min-w-0">
                  <div className="text-[13px] text-text">{p.name} <span className="text-text-3">{p.version} {p.marketplace}</span></div>
                  {p.description && <div className="truncate text-[12px] text-text-2">{p.description}</div>}
                </div>
                <span className="flex items-center gap-2">
                  <Switch on={p.enabled} label={`${p.enabled ? 'Disable' : 'Enable'} ${p.name}`} busy={!!busy} onChange={(v) => act(p.id, v ? 'enable' : 'disable')} />
                  <Button variant="ghost" disabled={!!busy} onClick={() => act(p.id, 'update')}>{busy === p.id ? 'Working...' : 'Update'}</Button>
                  <Button variant="ghost" disabled={!!busy} onClick={() => { if (window.confirm(`Uninstall ${p.name}?`)) void act(p.id, 'uninstall'); }}>Uninstall</Button>
                </span>
              </div>
            ))}
          </Field>
          <Field label="Available">
            {avail.length === 0 && <Hint>{q ? 'No match.' : 'Nothing available.'}</Hint>}
            {avail.map((p) => (
              <div key={p.id} className="st-row" aria-busy={busy === p.id}>
                <div className="min-w-0">
                  <div className="text-[13px] text-text">{p.name} <span className="text-text-3">{p.marketplace}{p.installs ? ` / ${p.installs} installs` : ''}</span></div>
                  {p.description && <div className="truncate text-[12px] text-text-2">{p.description}</div>}
                </div>
                <Button disabled={!!busy} onClick={() => act(p.id, 'install')}>{busy === p.id ? 'Installing...' : 'Install'}</Button>
              </div>
            ))}
          </Field>
        </>
      )}
    </>
  );
}
