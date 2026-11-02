import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Folder, GitBranch, Leaf, Send, Shield } from 'lucide-react';
import { Button, Menu, Segmented } from './ui';
import type { MenuEntry } from './ui';
import { MODELS, PERMISSION_MODES } from './models';
import { ModelPicker } from './ModelPicker';
import type { State } from './shared';
import { createSession, liveKey } from './api';
import type { PermissionMode } from './api';
import { readSettings } from './Settings';
import { useLiveSessions } from './useSession';

const modeEntries: MenuEntry[] = PERMISSION_MODES.map((m) => ({ value: m.id, label: m.label, secondary: m.blurb }));

export function SessionPickers({ model, mode, disabled, lockEngine, onModel, onMode }: {
  model: string; mode: PermissionMode | ''; disabled?: boolean;
  /** An open chat keeps its engine, so only offer models from it. */
  lockEngine?: boolean;
  onModel: (model: string) => void; onMode: (mode: PermissionMode) => void;
}) {
  const pm = PERMISSION_MODES.find((x) => x.id === mode);
  return <div className="flex flex-wrap items-center gap-2">
    <ModelPicker value={model} disabled={disabled} lockEngine={lockEngine} onSelect={onModel} />
    <Menu label="Permissions" title="Permissions for the next turn" disabled={disabled} value={pm?.id} entries={modeEntries} onSelect={(v) => onMode(v as PermissionMode)}
      trigger={<><Shield size={13} className="text-text-3" aria-hidden /><span>{pm?.label ?? 'Default permissions'}</span></>} />
  </div>;
}

const HOSTS = ['MAIN-PC', 'STREAM-PC'] as const;
export type NewChatHost = (typeof HOSTS)[number];
const load = (key: string): string => {
  try { return localStorage.getItem(key) ?? ''; } catch { return ''; }
};
const save = (key: string, value: string) => {
  try { localStorage.setItem(key, value); } catch { /* Optional remembered choices. */ }
};
const base = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;

export interface NewChatPageProps {
  initialCwd?: string;
  initialHost?: NewChatHost;
  onStarted: (key: string) => void;
  onCancel: () => void;
  /** Supply the shell snapshot to include observed projects and branch names. */
  state?: State;
}

export interface NewChatRequest { cwd?: string }

/** Register in the shell effect; return this cleanup from the effect. Pass detail.cwd as initialCwd. */
export function listenForNewChat(onNewChat: (detail: NewChatRequest) => void): () => void {
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<NewChatRequest>).detail;
    onNewChat({ cwd: typeof detail?.cwd === 'string' ? detail.cwd : undefined });
  };
  window.addEventListener('canopy:new-chat', listener);
  return () => window.removeEventListener('canopy:new-chat', listener);
}

export function NewChatPage({ initialCwd, initialHost = 'MAIN-PC', onStarted, onCancel, state }: NewChatPageProps) {
  const projectsId = useId();
  const { sessions } = useLiveSessions();
  const [defaults] = useState(() => readSettings().sessions);
  const [host, setHost] = useState<NewChatHost>(initialHost);
  const [cwd, setCwd] = useState(() => initialCwd ?? (defaults.cwd || load('aw.newSession.cwd')));
  const [model, setModel] = useState(() => [defaults.model, load('aw.newSession.model')].find(m => MODELS.some(x => x.id === m)) ?? MODELS[0].id);
  const [mode, setMode] = useState<PermissionMode>(() => ([defaults.permissionMode, load('aw.newSession.mode')].find(m => PERMISSION_MODES.some(({ id }) => id === m)) as PermissionMode) || 'default');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const starting = useRef(false);
  const [error, setError] = useState('');
  useEffect(() => { if (initialCwd !== undefined) setCwd(initialCwd); }, [initialCwd]);
  useEffect(() => { setHost(initialHost); }, [initialHost]);
  const observed = useMemo(() => Object.values(state?.sessions ?? {}).sort((a, b) => b.last_seen.localeCompare(a.last_seen)), [state]);
  const cwds = useMemo(() => [...new Set([...observed, ...sessions].filter(s => s.host === host && s.cwd).map(s => s.cwd!))], [observed, sessions, host]);
  const branch = observed.find(s => s.host === host && s.cwd === cwd.trim())?.git_branch;
  const canStart = host === 'MAIN-PC' && cwd.trim() !== '' && prompt.trim() !== '' && !busy;
  const start = async () => {
    if (!canStart || starting.current) return;
    starting.current = true;
    setBusy(true);
    setError('');
    try {
      const { id } = await createSession({ cwd: cwd.trim(), model, mode, prompt: prompt.trim() });
      save('aw.newSession.cwd', cwd.trim());
      save('aw.newSession.model', model);
      save('aw.newSession.mode', mode);
      onStarted(liveKey(id));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { starting.current = false; setBusy(false); }
  };

  return <section aria-label="New chat" className="relative isolate flex h-full min-h-0 flex-col overflow-y-auto bg-surface px-4 py-8 sm:px-8">
    <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/4 -z-10 flex items-center justify-around overflow-hidden text-done opacity-[0.06]">
      {[40, 64, 48, 72, 44, 56].map((size, i) => <Leaf key={i} size={size} strokeWidth={1} style={{ transform: `rotate(${i % 2 ? 35 : -25}deg)` }} />)}
    </div>
    <div className="m-auto w-full max-w-[720px] py-8">
      <h1 className="mb-8 text-center text-[clamp(24px,4vw,32px)] font-medium tracking-[-0.02em] text-text">What would you like to do?</h1>
      <form onSubmit={e => { e.preventDefault(); void start(); }} className="rounded-[var(--radius-m)] border border-border border-t-white/15 bg-[var(--overlay)] p-4 shadow-[var(--overlay-shadow)] backdrop-blur-xl">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-[var(--radius-s)] border border-border bg-raised px-2.5 text-text-2">
            <Folder size={14} aria-hidden className="shrink-0" />
            <input aria-label="Folder" list={projectsId} value={cwd} disabled={busy} onChange={e => setCwd(e.target.value)} placeholder="Type a path or choose a recent project" autoComplete="off" spellCheck={false} className="min-w-0 flex-1 bg-transparent py-1.5 text-[13px] text-text placeholder:text-text-2" />
            <datalist id={projectsId}>{cwds.map(path => <option key={path} value={path}>{base(path)}</option>)}</datalist>
          </label>
          <span title={branch ? `Last observed branch: ${branch}` : "Uses the folder's current branch."} className="inline-flex min-h-9 max-w-full items-center gap-2 rounded-[var(--radius-s)] border border-border px-2.5 text-[13px] text-text-2">
            <GitBranch size={14} aria-hidden className="shrink-0" /><span className="truncate">{branch || 'Current branch'}</span>
          </span>
        </div>
        <textarea aria-label="First prompt" autoFocus rows={5} value={prompt} disabled={busy} onChange={e => setPrompt(e.target.value)} placeholder="Describe a task, ask a question, or explore an idea"
          onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) { e.preventDefault(); void start(); } }}
          className="my-4 block min-h-32 w-full resize-y border-0 bg-transparent text-[15px] leading-[1.65] text-text placeholder:text-text-2" />
        <fieldset disabled={busy} className="mb-3 flex flex-wrap items-center gap-2">
          <legend className="mb-1 text-[12px] text-text-2">Run on</legend>
          <Segmented value={host} options={HOSTS.map(h => ({ value: h, label: h }))} onChange={setHost} />
        </fieldset>
        {host === 'STREAM-PC' && <p className="mb-3 text-[13px] text-text-2">Start STREAM-PC chats on STREAM-PC. They appear here for viewing.</p>}
        <div className="flex flex-wrap items-center gap-2">
          <SessionPickers model={model} mode={mode} disabled={busy} onModel={setModel} onMode={setMode} />
          <Button type="submit" icon={Send} variant="primary" disabled={!canStart} className="ml-auto">{busy ? 'Starting' : 'Send'}</Button>
        </div>
        {mode === 'bypassPermissions' && <p className="mt-3 text-[12px] text-amber">The agent can run any command and edit any file in this folder without asking.</p>}
        {error && <p role="alert" className="mt-3 text-[13px] text-stale">{error}</p>}
      </form>
      <div className="mt-3 flex justify-center"><Button onClick={onCancel} disabled={busy}>Cancel</Button></div>
    </div>
  </section>;
}

export function NewSession(p: { open: boolean; initialCwd?: string; onClose: () => void; state: State; onStarted?: (key: string) => void }) {
  if (!p.open) return null;
  return <NewChatPage initialCwd={p.initialCwd} state={p.state} onCancel={p.onClose} onStarted={key => { p.onStarted?.(key); p.onClose(); }} />;
}
