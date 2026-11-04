import { Fragment, useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Plus, RefreshCw, X } from 'lucide-react';
import { Button, IconButton, PageHeader, Panel } from '../ui';
import { CanopyMark } from '../CanopyMark';
import { setMachines } from '../machines';
import { loadVault, saveVault } from '../vault/store.ts';
import { useConnectors, signInConnector, statusText } from '../connectors/api';
import { INSTALL_URL } from '../connectors/ConnectorIcon';
import { getDetect, getHealth, getSetup, putSetup, type Detect, type EngineId, type Health, type Machine, type SetupConfig } from './api';

const ENGINE_LABEL: Record<EngineId, string> = { claude: 'Claude Code', codex: 'Codex', cursor: 'Cursor', grok: 'Grok' };
const samePath = (a: string | null | undefined, b: string) => (a ?? '').replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();
const message = (e: unknown) => (e instanceof Error ? e.message : 'Could not reach the Canopy server.');

function rel(iso: string | null, now: number): string {
  if (!iso) return 'never';
  const s = Math.max(0, now - Date.parse(iso)) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

function uptime(seconds: number): string {
  const d = Math.floor(seconds / 86400), h = Math.floor((seconds % 86400) / 3600), m = Math.floor((seconds % 3600) / 60);
  return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
}

/** Loads once, then every `every` ms while the tab is visible; `retry` reloads now. */
function useLoad<T>(load: (signal: AbortSignal) => Promise<T>, every = 0) {
  const [data, setData] = useState<T | null>(null);
  const [at, setAt] = useState(0);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const retry = useCallback(() => setTick((n) => n + 1), []);
  useEffect(() => {
    const ac = new AbortController();
    const run = async () => {
      try { setData(await load(ac.signal)); setAt(Date.now()); setError(''); }
      catch (e) { if (!ac.signal.aborted) setError(message(e)); }
    };
    const whenVisible = () => { if (document.visibilityState === 'visible') void run(); };
    void run();
    if (!every) return () => ac.abort();
    const timer = setInterval(whenVisible, every);
    document.addEventListener('visibilitychange', whenVisible);
    return () => { ac.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', whenVisible); };
  }, [load, every, tick]);
  return { data, at, error, retry };
}

function Skeleton({ rows, label }: { rows: number; label: string }) {
  return (
    <div className="flex flex-col gap-3" role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => <span key={i} className="su-skel" style={{ width: `${100 - (i % 3) * 18}%` }} aria-hidden="true" />)}
    </div>
  );
}

function Failed({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3" role="alert">
      <p className="text-[13px] text-text">{error}</p>
      <Button icon={RefreshCw} onClick={onRetry}>Retry</Button>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: (id: string, describedBy?: string) => ReactNode }) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className="su-field">
      <label htmlFor={id}>{label}</label>
      {children(id, hint ? hintId : undefined)}
      {hint && <p id={hintId} className="text-[12px] text-text-3">{hint}</p>}
    </div>
  );
}

const loadSetup = (signal: AbortSignal) => Promise.all([getSetup(signal), getDetect(signal), loadVault()]);

/** First run: name and machine, what Canopy found, vault and other machines. Finish or Skip both mark setup done. */
export function SetupScreen({ onDone }: { onDone: () => void }) {
  const { data, error, retry } = useLoad(loadSetup);
  return (
    <main id="main" tabIndex={-1} className="su-page outline-none">
      <div className="su-card">
        <header className="su-head">
          <CanopyMark size={28} sprout />
          <h1>Welcome to Canopy</h1>
          <p className="text-[14px] text-text-2">Three short steps. Everything here can be changed later in Settings.</p>
        </header>
        {error ? <Failed error={error} onRetry={retry} />
          : data ? <SetupForm cfg={data[0]} firstDetect={data[1]} linked={data[2].path ? { name: data[2].name ?? data[2].path, path: data[2].path } : null} onDone={onDone} />
          : <Skeleton rows={6} label="Looking at this machine" />}
      </div>
    </main>
  );
}

type Vault = { name: string; path: string };

function SetupForm({ cfg, firstDetect, linked, onDone }: { cfg: SetupConfig; firstDetect: Detect; linked: Vault | null; onDone: () => void }) {
  const [det, setDet] = useState(firstDetect);
  const local = cfg.machines.find((m) => m.local) ?? { name: cfg.localMachine, label: det.hostname, local: true };
  const [user, setUser] = useState(cfg.user || det.user);
  const [label, setLabel] = useState(local.label || det.hostname);
  const [others, setOthers] = useState<Machine[]>(cfg.machines.filter((m) => !m.local));
  const [vaultPath, setVaultPath] = useState(linked?.path ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const { list: connectors, reload: reloadConnectors } = useConnectors();
  const models = connectors?.filter((c) => c.group === 'Models');
  const vaults = linked && !det.vaults.some((v) => samePath(v.path, linked.path)) ? [linked, ...det.vaults] : det.vaults;

  // On a fresh install the engine probe may still be running; poll until it reports.
  useEffect(() => {
    if (!det.probing) return;
    const ac = new AbortController();
    const t = setTimeout(() => {
      getDetect(ac.signal).then(setDet, () => { if (!ac.signal.aborted) setDet((d) => ({ ...d })); });
    }, 2000);
    return () => { ac.abort(); clearTimeout(t); };
  }, [det]);

  const setOther = (i: number, patch: Partial<Machine>) => setOthers((list) => list.map((m, j) => (j === i ? { ...m, ...patch } : m)));

  const save = async (patch: Parameters<typeof putSetup>[0]) => {
    setBusy(true); setErr('');
    try { setMachines(await putSetup(patch)); onDone(); }
    catch (e) { setErr(message(e)); setBusy(false); }
  };

  const finish = async () => {
    const machines: Machine[] = [
      { ...local, label: label.trim() || local.label },
      ...others.map((m) => ({ ...m, name: m.name.trim().toUpperCase(), label: m.label.trim() || m.name.trim(), local: false, ssh: m.ssh?.trim() || undefined })),
    ];
    const names = machines.map((m) => m.name);
    if (names.some((n) => !n)) { setErr('Every machine needs a computer name.'); return; }
    if (new Set(names).size !== names.length) { setErr('Two machines have the same computer name.'); return; }
    if (!samePath(linked?.path, vaultPath)) {
      setBusy(true); setErr('');
      try { await saveVault({ path: vaultPath || null }); } catch (e) { setErr(message(e)); setBusy(false); return; }
    }
    await save({ user: user.trim() || det.user, setupDone: true, machines });
  };

  return (
    <form className="flex flex-col gap-6" onSubmit={(e) => { e.preventDefault(); void finish(); }}>
      <ol className="su-steps">
        <li className="su-step">
          <span className="su-num" aria-hidden="true">1</span>
          <h2>You and this machine</h2>
          <div className="su-body su-grid2">
            <Field label="Your name">{(id) => <input id={id} className="st-input" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="name" />}</Field>
            <Field label="This machine" hint={`Computer name ${local.name}`}>{(id, hintId) => <input id={id} className="st-input" aria-describedby={hintId} value={label} onChange={(e) => setLabel(e.target.value)} />}</Field>
          </div>
        </li>

        <li className="su-step">
          <span className="su-num" aria-hidden="true">2</span>
          <h2>What Canopy found</h2>
          <div className="su-body">
            {models ? (
              <ul className="su-found" aria-label="Agent CLIs">
                {models.map((c) => (
                  <li key={c.id} data-testid={`setup-${c.id}`}>
                    <span className={`su-dot ${c.status.installed ? 'is-on' : ''}`} aria-hidden="true" />
                    <span className="text-text">{c.name}</span>
                    <span className="su-ver">{statusText(c.status)}</span>
                    {!c.status.installed && INSTALL_URL[c.id] && <a className="text-[12px] underline" href={INSTALL_URL[c.id]} target="_blank" rel="noreferrer">How to install {c.name}</a>}
                    {c.status.installed && !c.status.signedIn && (
                      <Button disabled={!!c.status.pending} onClick={() => { void signInConnector(c.id).then(() => reloadConnectors(), (e) => setErr(message(e))); }}>{c.status.pending ? 'Signing in' : 'Sign in'}</Button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <ul className="su-found" aria-label="Installed agents" aria-busy={det.probing || undefined}>
                {det.engines.map((e) => (
                  <li key={e.id}>
                    <span className={`su-dot ${e.installed ? 'is-on' : ''}`} aria-hidden="true" />
                    <span className="text-text">{ENGINE_LABEL[e.id] ?? e.id}</span>
                    <span className="su-ver">{e.installed ? (e.version?.replace(/\s*[([].*$/, '') || 'Installed') : det.probing ? 'Checking...' : 'Not installed'}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </li>

        <li className="su-step">
          <span className="su-num" aria-hidden="true">3</span>
          <h2>Vault and other machines</h2>
          <div className="su-body">
            <fieldset className="su-field">
              <legend className="su-label">Obsidian vault (optional)</legend>
              {vaults.length === 0
                ? <p className="text-[13px] text-text-2">No Obsidian vaults found on this PC. Link one later from Settings.</p>
                : (
                  <div className="vt-list">
                    {[...vaults, { name: linked ? 'No vault (unlinks the current one)' : 'No vault for now', path: '' }].map((v) => (
                      <label key={v.path} className="vt-pick">
                        <input type="radio" name="vault" value={v.path} checked={samePath(vaultPath, v.path)} onChange={() => setVaultPath(v.path)} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13px] text-text">{v.name}</span>
                          {v.path && <span className="block text-[12px] text-text-2" style={{ overflowWrap: 'anywhere' }}>{v.path}</span>}
                        </span>
                      </label>
                    ))}
                  </div>
                )}
            </fieldset>

            <fieldset className="su-field">
              <legend className="su-label">Other machines (optional)</legend>
              {others.length === 0 && <p className="text-[13px] text-text-2">Only this machine for now. Add another PC if it also runs agents.</p>}
              {others.map((m, i) => (
                <div key={i} className="su-machine">
                  <Field label="Label">{(id) => <input id={id} className="st-input" value={m.label} onChange={(e) => setOther(i, { label: e.target.value })} />}</Field>
                  <Field label="Computer name">{(id) => <input id={id} className="st-input" value={m.name} placeholder="LAPTOP" onChange={(e) => setOther(i, { name: e.target.value })} />}</Field>
                  <Field label="SSH (optional)">{(id) => <input id={id} className="st-input" value={m.ssh ?? ''} placeholder="user@host" onChange={(e) => setOther(i, { ssh: e.target.value })} />}</Field>
                  <IconButton icon={X} label={`Remove ${m.label || m.name || 'machine'}`} onClick={() => setOthers((list) => list.filter((_, j) => j !== i))} />
                </div>
              ))}
              <div><Button icon={Plus} variant="ghost" onClick={() => setOthers((list) => [...list, { name: '', label: '', local: false }])}>Add a machine</Button></div>
            </fieldset>
          </div>
        </li>
      </ol>

      {err && <p role="alert" className="text-[13px] text-stale">{err}</p>}
      <div className="su-actions">
        <Button variant="ghost" disabled={busy} onClick={() => void save({ setupDone: true })}>Skip for now</Button>
        <Button variant="primary" type="submit" disabled={busy}>{busy ? 'Saving...' : 'Finish'}</Button>
      </div>
    </form>
  );
}

const tone = (iso: string | null, now: number) => {
  const age = iso ? now - Date.parse(iso) : Infinity;
  return age < 600_000 ? 'active' : age < 86_400_000 ? 'recent' : 'quiet';
};
const TONE_TEXT = { active: 'Active', recent: 'Seen in the last day', quiet: 'Quiet' } as const;

/** Server and one row per machine; refreshes every 15 s while the tab is visible. */
export function HealthPage({ embedded }: { embedded?: boolean } = {}) {
  const { data, at, error, retry } = useLoad(getHealth, 15_000);
  const [adding, setAdding] = useState<string | null>(null);
  const [addErr, setAddErr] = useState('');
  const saving = useRef(false);
  const now = data ? Date.parse(data.now) || Date.now() : Date.now();

  // One save at a time, each built from the server's latest config, so two adds cannot overwrite each other.
  const addMachine = async (name: string) => {
    if (saving.current) return;
    saving.current = true; setAdding(name); setAddErr('');
    try {
      const cfg = await getSetup();
      if (!cfg.machines.some((m) => m.name === name)) setMachines(await putSetup({ machines: [...cfg.machines, { name, label: name, local: false }] }));
      retry();
    } catch (e) { setAddErr(message(e)); }
    saving.current = false; setAdding(null);
  };

  const checked = data ? `Updated ${new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}. Refreshes every 15 s.` : 'Checking the server';
  return (
    <div className={embedded ? undefined : 'hl-page'}>
      <div className={embedded ? 'flex flex-col gap-4' : 'hl-wrap'}>
        {embedded
          ? <div className="flex items-center justify-between gap-3"><p className="text-[12px] text-text-2">{checked}</p><Button icon={RefreshCw} onClick={retry}>Refresh</Button></div>
          : <PageHeader title="Health" subtitle={checked} actions={<Button icon={RefreshCw} onClick={retry}>Refresh</Button>} />}
        {error && !data && <Failed error={error} onRetry={retry} />}
        {!error && !data && <Skeleton rows={5} label="Checking the server" />}
        {data && <HealthBody h={data} now={now} stale={error} adding={adding} addErr={addErr} onAdd={addMachine} />}
      </div>
    </div>
  );
}

const PATH_STYLE = { overflowWrap: 'normal', wordBreak: 'keep-all' } as const;
/** A path wraps only after a separator (a <wbr> after each slash), never mid-word. */
function breakablePath(path: string): ReactNode {
  const parts = path.split(/(?<=[\\/])/);
  return parts.map((part, i) => <Fragment key={i}>{part}{i < parts.length - 1 && <wbr />}</Fragment>);
}

function HealthBody({ h, now, stale, adding, addErr, onAdd }: { h: Health; now: number; stale: string; adding: string | null; addErr: string; onAdd: (name: string) => void }) {
  return (
    <>
      {stale && <p role="status" className="text-[13px] text-stale">Last refresh failed: {stale}. Showing the previous result.</p>}
      <div className="hl-grid">
        <Panel title="Server">
          <dl className="hl-dl">
            <dt>Uptime</dt><dd>{uptime(h.server.uptime)}</dd>
            <dt>Port</dt><dd>{h.server.port}</dd>
            <dt>Data folder</dt><dd className="hl-path" style={PATH_STYLE} title={h.server.dataDir}>{breakablePath(h.server.dataDir)}</dd>
            <dt>Config</dt><dd className="hl-path" style={PATH_STYLE} title={h.server.configPath}>{breakablePath(h.server.configPath)}</dd>
          </dl>
        </Panel>
      </div>

      <Panel title="Machines">
        {h.machines.length === 0
          ? <div className="flex flex-col items-start gap-3"><p className="text-[13px] text-text-2">No machines configured yet.</p><Button onClick={() => { location.search = '?setup=1'; }}>Open setup</Button></div>
          : (
            <ul className="hl-rows">
              {h.machines.map((m) => {
                const t = tone(m.lastEvent, now);
                return (
                  <li key={m.name} className="hl-row">
                    <span className={`hl-dot is-${t}`} aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="hl-name">{m.label}{m.local && <span className="hl-meta"> · this machine</span>}{m.label !== m.name && <span className="hl-meta"> · {m.name}</span>}</span>
                      <span className="block hl-meta"><span className="sr-only">{TONE_TEXT[t]}. </span>{m.lastEvent ? `${m.lastEventName ?? 'Event'} · ${rel(m.lastEvent, now)}` : 'No events yet'}</span>
                    </span>
                    <span className="hl-count">{m.events24h.toLocaleString('en-US')} {m.events24h === 1 ? 'event' : 'events'} in 24 h</span>
                  </li>
                );
              })}
            </ul>
          )}
      </Panel>

      <Panel title="Unknown hosts">
        {h.unknownHosts.length === 0
          ? <p className="text-[13px] text-text-2">Every host that sent events in the last 24 h is configured.</p>
          : (
            <ul className="hl-rows">
              {h.unknownHosts.map((u) => (
                <li key={u.name} className="hl-row">
                  <span className="hl-dot is-recent" aria-hidden="true" />
                  <span className="min-w-0"><span className="hl-name">{u.name}</span><span className="block hl-meta">Sent events {rel(u.lastEvent, now)}, not in your machines yet</span></span>
                  <Button icon={Plus} disabled={adding !== null} onClick={() => onAdd(u.name)}>{adding === u.name ? 'Adding...' : 'Add machine'}</Button>
                </li>
              ))}
            </ul>
          )}
        {addErr && <p role="alert" className="mt-2 text-[13px] text-stale">{addErr}</p>}
      </Panel>
    </>
  );
}
