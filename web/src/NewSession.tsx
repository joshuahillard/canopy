import { useEffect, useMemo, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Button, GlassOverlay, Segmented } from './ui';
import type { State } from './shared';
import { FALLBACK_MODELS, PERMISSION_MODES, createSession, listModels, liveKey } from './api';
import type { PermissionMode } from './api';
import { readSettings } from './Settings';

const HOSTS = ['MAIN-PC', 'STREAM-PC'] as const;
type Host = (typeof HOSTS)[number];

const MODE_LABELS: Record<PermissionMode, string> = {
  default: 'Ask',
  acceptEdits: 'Accept edits',
  plan: 'Plan',
  bypassPermissions: 'Bypass',
};

const K_CWD = 'aw.newSession.cwd';
const K_MODEL = 'aw.newSession.model';
const K_MODE = 'aw.newSession.mode';

const load = (k: string): string => {
  try { return localStorage.getItem(k) ?? ''; } catch { return ''; }
};
const save = (k: string, v: string) => {
  try { localStorage.setItem(k, v); } catch { /* storage unavailable */ }
};
const base = (p: string) => p.replace(/[\/]+$/, '').split(/[\/]/).pop() || p;

const field = 'h-8 rounded-[6px] border border-border bg-transparent px-2 text-[13px] text-text';
const label = 'text-[12px] text-text-3';

export function NewSession(p: { open: boolean; onClose: () => void; state: State; onStarted?: (key: string) => void }) {
  const [host, setHost] = useState<Host>('MAIN-PC');
  const [cwd, setCwd] = useState('');
  const [models, setModels] = useState<string[]>(FALLBACK_MODELS);
  const [model, setModel] = useState('');
  const [defModel, setDefModel] = useState('');
  const [mode, setMode] = useState<PermissionMode>('default');
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!p.open) return;
    setError('');
    const d = readSettings().sessions;
    const lastMode = load(K_MODE) as PermissionMode;
    setCwd(d.cwd || load(K_CWD));
    setModel('');
    setDefModel(d.model);
    setMode(PERMISSION_MODES.includes(d.permissionMode as PermissionMode) ? (d.permissionMode as PermissionMode) : PERMISSION_MODES.includes(lastMode) ? lastMode : 'default');
    let live = true;
    listModels()
      .then((m) => { if (live && m.length) setModels(m); })
      .catch(() => {});
    return () => { live = false; };
  }, [p.open]);

  const effModel = [model, defModel, load(K_MODEL)].find((m) => m && models.includes(m)) ?? models[0] ?? '';

  const cwds = useMemo(() => {
    const set = new Set<string>();
    for (const s of Object.values(p.state.sessions)) if (s.host === host && s.cwd) set.add(s.cwd);
    return [...set].sort();
  }, [p.state, host]);

  const mainOnly = host === 'MAIN-PC';
  const path = cwd.trim();
  const canStart = mainOnly && path !== '' && prompt.trim() !== '' && !busy;

  const start = async () => {
    if (!canStart) return;
    setBusy(true);
    setError('');
    try {
      const { id } = await createSession({ cwd: path, model: effModel || undefined, mode, prompt, title: title.trim() || undefined });
      save(K_CWD, path);
      save(K_MODEL, effModel);
      save(K_MODE, mode);
      setPrompt('');
      setTitle('');
      p.onStarted?.(liveKey(id));
      p.onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void start(); }
  };

  return (
    <GlassOverlay open={p.open} onClose={p.onClose} className="w-[560px] p-4">
      <div className="flex flex-col gap-3" onKeyDown={onKey}>
        <div className="text-[15px] font-semibold text-text">New session</div>
        <Segmented value={host} options={HOSTS.map((h) => ({ value: h, label: h }))} onChange={setHost} />
        {!mainOnly && <div className="text-[12px] text-text-3">STREAM-PC sessions arrive with Agent Watch Node</div>}

        <label className="flex flex-col gap-1">
          <span className={label}>Project</span>
          <select aria-label="Known projects" value={cwds.includes(cwd) ? cwd : ''} onChange={(e) => e.target.value && setCwd(e.target.value)} className={field}>
            <option value="">Select a known project</option>
            {cwds.map((c) => (
              <option key={c} value={c} title={c}>{base(c)}</option>
            ))}
          </select>
        </label>
        <input aria-label="Project path" value={cwd} onChange={(e) => setCwd(e.target.value)} placeholder="Project path" spellCheck={false} className={`${field} font-mono`} />

        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1">
            <span className={label}>Model</span>
            <select value={effModel} onChange={(e) => setModel(e.target.value)} className={field}>
              {models.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className={label}>Permission mode</span>
            <select value={mode} onChange={(e) => setMode(e.target.value as PermissionMode)} className={field}>
              {PERMISSION_MODES.map((m) => <option key={m} value={m}>{MODE_LABELS[m]}</option>)}
            </select>
          </label>
        </div>

        <input aria-label="Title (optional)" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (optional)" className={field} />
        <textarea
          aria-label="First prompt"
          autoFocus
          rows={4}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="First prompt (Ctrl+Enter to start)"
          className="resize-none rounded-[6px] border border-border bg-transparent p-2 text-[13px] text-text"
        />
        {error && <div role="alert" className="text-[12px] text-stale">{error}</div>}
        <div className="flex justify-end">
          <Button variant="primary" onClick={() => void start()} disabled={!canStart}>{busy ? 'Starting' : 'Start'}</Button>
        </div>
      </div>
    </GlassOverlay>
  );
}
