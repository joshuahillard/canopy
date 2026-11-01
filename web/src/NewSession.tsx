import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Shield } from 'lucide-react';
import { Button, GlassOverlay, Menu, Segmented } from './ui';
import type { MenuEntry } from './ui';
import { ENGINES, MODELS, PERMISSION_MODES, engineColor, engineOf, modelInfo } from './models';
import type { State } from './shared';
import { createSession, liveKey } from './api';
import type { PermissionMode } from './api';
import { readSettings } from './Settings';

const field = 'min-h-8 rounded-[var(--radius-s)] border border-border bg-raised px-2 text-[13px] text-text';
const dotFor = (model: string) => <span className="h-2 w-2 rounded-full" style={{ background: engineColor(engineOf(model)) }} />;
const entriesFor = (only?: string): MenuEntry[] => ENGINES.filter((e) => !only || e.id === only).flatMap((e) => [
  { heading: e.label },
  ...MODELS.filter((m) => m.engine === e.id).map((m) => ({ value: m.id, label: m.label, secondary: m.blurb, icon: dotFor(m.id) })),
]);
const modeEntries: MenuEntry[] = PERMISSION_MODES.map((m) => ({ value: m.id, label: m.label, secondary: m.blurb }));

export function SessionPickers({ model, mode, disabled, lockEngine, onModel, onMode }: {
  model: string; mode: PermissionMode | ''; disabled?: boolean;
  /** An open chat keeps its engine, so only offer models from it. */
  lockEngine?: boolean;
  onModel: (model: string) => void; onMode: (mode: PermissionMode) => void;
}) {
  const m = modelInfo(model);
  const pm = PERMISSION_MODES.find((x) => x.id === mode);
  return <div className="flex flex-wrap items-center gap-2">
    <Menu label="Model" title="Model for the next turn" disabled={disabled} value={m?.id} entries={entriesFor(lockEngine && model ? engineOf(model) : undefined)} onSelect={onModel}
      trigger={<>{dotFor(model)}<span>{m?.label ?? (model || 'Default model')}</span></>} />
    <Menu label="Permissions" title="Permissions for the next turn" disabled={disabled} value={pm?.id} entries={modeEntries} onSelect={(v) => onMode(v as PermissionMode)}
      trigger={<><Shield size={13} className="text-text-3" aria-hidden /><span>{pm?.label ?? 'Default permissions'}</span></>} />
  </div>;
}

const HOSTS = ['MAIN-PC', 'STREAM-PC'] as const;
type Host = (typeof HOSTS)[number];
const load = (key: string): string => {
  try { return localStorage.getItem(key) ?? ''; } catch { return ''; }
};
const save = (key: string, value: string) => {
  try { localStorage.setItem(key, value); } catch { /* Optional remembered choices. */ }
};
const base = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;

export function NewSession(p: { open: boolean; onClose: () => void; state: State; onStarted?: (key: string) => void }) {
  const [host, setHost] = useState<Host>('MAIN-PC');
  const [cwd, setCwd] = useState('');
  const [model, setModel] = useState(MODELS[0].id);
  const [mode, setMode] = useState<PermissionMode>('default');
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const close = useRef(p.onClose);
  close.current = p.onClose;
  const dismiss = useCallback(() => { if (!busy) close.current(); }, [busy]);

  useEffect(() => {
    if (!p.open) return;
    setError('');
    const defaults = readSettings().sessions;
    setCwd(defaults.cwd || load('aw.newSession.cwd'));
    setModel([defaults.model, load('aw.newSession.model')].find((m) => MODELS.some((x) => x.id === m)) ?? MODELS[0].id);
    const permission = [defaults.permissionMode, load('aw.newSession.mode')].find((m) => PERMISSION_MODES.some(({ id }) => id === m));
    setMode(permission as PermissionMode || 'default');
  }, [p.open]);

  const cwds = useMemo(() => [...new Set(Object.values(p.state.sessions).filter((s) => s.host === host && s.cwd).map((s) => s.cwd!))].sort(), [p.state, host]);
  const canStart = host === 'MAIN-PC' && cwd.trim() !== '' && prompt.trim() !== '' && !busy;
  const start = async () => {
    if (!canStart) return;
    setBusy(true);
    setError('');
    try {
      const { id } = await createSession({ cwd: cwd.trim(), model, mode, prompt: prompt.trim(), title: title.trim() || undefined });
      save('aw.newSession.cwd', cwd.trim());
      save('aw.newSession.model', model);
      save('aw.newSession.mode', mode);
      setPrompt('');
      setTitle('');
      p.onStarted?.(liveKey(id));
      p.onClose();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) { e.preventDefault(); void start(); }
  };

  return <GlassOverlay open={p.open} onClose={dismiss} label="New chat" className="w-[560px] max-w-[calc(100vw-32px)] p-4">
    <div className="flex flex-col gap-3" onKeyDown={onKey}>
      <h2 className="text-[15px] font-semibold text-text">New chat</h2>
      <Segmented value={host} options={HOSTS.map((h) => ({ value: h, label: h }))} onChange={setHost} />
      {host !== 'MAIN-PC' && <p className="text-[13px] text-text-2">Start STREAM-PC chats on STREAM-PC. They appear here for viewing.</p>}
      <label className="flex flex-col gap-1 text-[13px] text-text-2">Project
        <Menu label="Known projects" disabled={busy || cwds.length === 0} width={420} className="w-full justify-between" value={cwd}
          entries={cwds.map((c) => ({ value: c, label: base(c), secondary: c }))} onSelect={setCwd}
          trigger={<span className="truncate">{cwds.includes(cwd) ? base(cwd) : cwds.length ? 'Select a known project' : 'No known projects'}</span>} />
      </label>
      <input aria-label="Project path" value={cwd} disabled={busy} onChange={(e) => setCwd(e.target.value)} placeholder="Project path" spellCheck={false} className={field} />
      <SessionPickers model={model} mode={mode} disabled={busy} onModel={setModel} onMode={setMode} />
      <input aria-label="Title (optional)" value={title} disabled={busy} onChange={(e) => setTitle(e.target.value)} placeholder="Title (optional)" className={field} />
      <textarea aria-label="First prompt" autoFocus rows={4} value={prompt} disabled={busy} onChange={(e) => setPrompt(e.target.value)} placeholder="What would you like to do?" className="resize-y rounded-[var(--radius-s)] border border-border bg-raised p-3 text-sm text-text" />
      {error && <div role="alert" className="text-[13px] text-stale">{error}</div>}
      <div className="flex justify-end gap-2">
        <Button onClick={p.onClose} disabled={busy}>Cancel</Button>
        <Button variant="primary" onClick={() => void start()} disabled={!canStart}>{busy ? 'Starting' : 'Start chat'}</Button>
      </div>
    </div>
  </GlassOverlay>;
}
