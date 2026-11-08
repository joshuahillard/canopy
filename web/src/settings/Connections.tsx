// Settings > Connections: the machines Canopy listens to, from canopy.json through the setup API.
import { useCallback, useEffect, useState } from 'react';
import { Globe, Plus, Trash2 } from 'lucide-react';
import { getHealth, getSetup, putSetup } from '../setup/api';
import { repairHooks } from '../connectors/api';
import type { Health, Machine } from '../setup/api';
import { useEngines } from '../ModelPicker';
import { setMachines as publishMachines } from '../machines';
import { load as loadProjects } from '../projects/projects';
import { hooksMessage, machineUp } from './connectionsModel';

const ago = (iso: string | null) => {
  if (!iso) return 'No events yet';
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (s < 60) return 'Seen just now';
  if (s < 3600) return `Seen ${Math.round(s / 60)} min ago`;
  if (s < 86400) return `Seen ${Math.round(s / 3600)} h ago`;
  return `Seen ${Math.round(s / 86400)} d ago`;
};
/** The machines block, the last group on the Providers page. */
export function MachinesSection() {
  const { data: enginesData, refresh: probeMachines } = useEngines();
  const [machines, setMachines] = useState<Machine[] | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [host, setHost] = useState('');
  const [ip, setIp] = useState('');
  const [busy, setBusy] = useState(false);
  const [hooks, setHooks] = useState('');

  const load = useCallback(async () => {
    try {
      const [s, h] = await Promise.all([getSetup(), getHealth()]);
      setMachines(s.machines); setHealth(h); setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load machines.'); }
  }, []);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 15_000); return () => clearInterval(t); }, [load]);

  const save = async (next: Machine[]) => {
    setBusy(true); setError('');
    try {
      const s = await putSetup({ machines: next });
      setMachines(s.machines); publishMachines(s); void loadProjects(); void probeMachines();
      setHealth(await getHealth());
      return true;
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not save.'); return false; }
    finally { setBusy(false); }
  };
  const add = async () => {
    if (!machines || !name.trim()) return;
    const h = host.trim(), a = ip.trim();
    if (await save([...machines, { name: name.trim(), label: name.trim(), local: false, ...(h ? { ssh: h } : {}), ...(a ? { ip: a } : {}) }])) { setAdding(false); setName(''); setHost(''); setIp(''); }
  };
  const remove = async (n: string) => { if (machines && await save(machines.filter((m) => m.name !== n))) setConfirm(null); };

  return (
    <>
      <section className="flex flex-col gap-2">
        <div className="flex items-end justify-between gap-4">
          <h4 className="text-[length:var(--fs-body)] font-semibold text-text">Your machines</h4>
          <button type="button" className="pv-ghost" aria-expanded={adding} title="Add a machine Canopy should listen to" onClick={() => setAdding((v) => !v)}><Plus size={13} aria-hidden />Add machine</button>
        </div>
        {error && <p role="alert" className="text-[length:var(--fs-meta)]" style={{ color: 'var(--danger, #e5484d)' }}>{error}</p>}
        <div className="pv-card" data-testid="machines">
          {adding && (
            <form className="pv-row cn-form" onSubmit={(e) => { e.preventDefault(); void add(); }}>
              <input className="st-input" aria-label="Machine name" placeholder="Name, e.g. LAPTOP" title="The name the machine reports as its host" value={name} onChange={(e) => setName(e.target.value)} />
              <input className="st-input" aria-label="Host" placeholder="Host, e.g. josh@laptop" title="SSH target, user@host or host. Optional." value={host} onChange={(e) => setHost(e.target.value)} />
              <input className="st-input" aria-label="IP address" placeholder="IP, e.g. 192.168.1.20" title="The address its events come from, so Canopy accepts them. Optional." value={ip} onChange={(e) => setIp(e.target.value)} />
              <button type="submit" className="pv-ghost" disabled={busy || !machines || !name.trim()}>Save</button>
              <button type="button" className="pv-ghost" onClick={() => setAdding(false)}>Cancel</button>
            </form>
          )}
          {machines?.map((m) => {
            const h = health?.machines.find((x) => x.name === m.name);
            const up = machineUp(m, !!enginesData?.hosts?.[m.name]?.ok, h?.lastEvent ?? null);
            return (
              <div key={m.name} className="pv-row" data-testid={`machine-${m.name}`}>
                <div className="flex min-w-0 items-center gap-3">
                  <span className="pv-tile"><Globe size={15} aria-hidden /></span>
                  <div className="min-w-0">
                    <div className="text-[length:var(--fs-body)] font-semibold text-text">{m.name}</div>
                    <p className="pv-sub" style={{ marginTop: 0 }} title="How Canopy reaches this machine">{m.local ? 'This PC' : m.ssh ? `SSH · ${m.ssh}` : 'Sends events'} · {m.local ? 'Local' : ago(h?.lastEvent ?? null)}</p>
                  </div>
                </div>
                <div className="pv-controls">
                  <span className="flex items-center gap-2 text-[length:var(--fs-meta)] text-text-2" title={up ? 'Reachable' : 'Not reachable'}>
                    <span className={`pv-dot${up ? ' is-ok' : ''}`} aria-hidden />{up ? 'Connected' : 'Offline'}
                  </span>
                  {!m.local && (confirm === m.name ? (
                    <>
                      <button type="button" className="pv-ghost" disabled={busy} onClick={() => void remove(m.name)}>Remove {m.name}?</button>
                      <button type="button" className="pv-ghost" onClick={() => setConfirm(null)}>Cancel</button>
                    </>
                  ) : (
                    <button type="button" className="pv-ghost" aria-label={`Remove ${m.name}`} title="Remove this machine" onClick={() => setConfirm(m.name)}><Trash2 size={13} aria-hidden /></button>
                  ))}
                </div>
              </div>
            );
          })}
          {!machines && !error && <div className="pv-row text-[length:var(--fs-meta)] text-text-2">Loading</div>}
          <div className="pv-row" data-testid="hooks-row">
            <div className="min-w-0">
              <div className="text-[length:var(--fs-body)] font-semibold text-text">Hooks</div>
              <p className="pv-sub" style={{ marginTop: 0 }} role="status">{hooks || 'Agent activity comes in through hooks.'}</p>
            </div>
            <div className="pv-controls">
              <button type="button" className="pv-ghost" disabled={busy} title="Check the hooks and fix any that are missing" onClick={async () => {
                setBusy(true);
                try { const r = await repairHooks(); setHooks(hooksMessage(r)); }
                catch (e) { setHooks(e instanceof Error ? e.message : 'Hook repair failed.'); }
                finally { setBusy(false); }
              }}>Repair hooks</button>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

