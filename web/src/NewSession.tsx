import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Button, GlassOverlay, Segmented } from './ui';
import type { State } from './shared';
import { FALLBACK_MODELS, createSession, liveKey } from './api';
import type { PermissionMode } from './api';
import { readSettings } from './Settings';

const MODES: { value: PermissionMode; label: string }[] = [
  { value: 'bypassPermissions', label: 'Full access' },
  { value: 'default', label: 'Ask me' },
  { value: 'plan', label: 'Plan' },
];
const MODEL_NAMES = ['Opus 5.5', 'Sonnet 5.5', 'Haiku 5.5'];
const field = 'min-h-8 rounded-[var(--radius-s)] border border-border bg-raised px-2 text-[13px] text-text';

export function SessionPickers({ model, mode, disabled, onModel, onMode }: {
  model: string; mode: PermissionMode | ''; disabled?: boolean;
  onModel: (model: string) => void; onMode: (mode: PermissionMode) => void;
}) {
  return <div className="flex flex-wrap items-center gap-2">
    <select aria-label="Model" title="Model for the next turn" value={model} disabled={disabled} onChange={(e) => onModel(e.target.value)} className={field}>
      {!FALLBACK_MODELS.includes(model) && <option value={model} disabled>{model || 'Default model'}</option>}
      {FALLBACK_MODELS.map((value, i) => <option key={value} value={value}>{MODEL_NAMES[i]}</option>)}
    </select>
    <select aria-label="Permissions" title="Permissions for the next turn" value={mode} disabled={disabled} onChange={(e) => onMode(e.target.value as PermissionMode)} className={field}>
      {!MODES.some((m) => m.value === mode) && <option value={mode} disabled>{mode === 'acceptEdits' ? 'Accept edits' : 'Default permissions'}</option>}
      {MODES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
    </select>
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
  const [model, setModel] = useState(FALLBACK_MODELS[0]);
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
    setModel([defaults.model, load('aw.newSession.model')].find((m) => FALLBACK_MODELS.includes(m)) ?? FALLBACK_MODELS[0]);
    const permission = [defaults.permissionMode, load('aw.newSession.mode')].find((m) => MODES.some(({ value }) => value === m));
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
        <select aria-label="Known projects" value={cwds.includes(cwd) ? cwd : ''} onChange={(e) => e.target.value && setCwd(e.target.value)} disabled={busy} className={field}>
          <option value="">Select a known project</option>
          {cwds.map((c) => <option key={c} value={c} title={c}>{base(c)}</option>)}
        </select>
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
