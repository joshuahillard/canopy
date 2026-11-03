import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Folder, FolderOpen, GitBranch, Shield, UserRound } from 'lucide-react';
import { FolderBrowser } from './FolderBrowser';
import { Menu } from './ui';
import { CanopyMark } from './CanopyMark';
import { LeafBreeze } from './LeafBreeze';
import type { MenuEntry } from './ui';
import { MODELS, PERMISSION_MODES, engineOf } from './models';
import { ModelPicker } from './ModelPicker';
import type { State } from './shared';
import { createSession, liveKey } from './api';
import type { PermissionMode } from './api';
import { readSettings } from './Settings';
import { useLiveSessions } from './useSession';
import { useSlashPrompts } from './qol/SlashPrompts';
import { useFileMentions } from './qol/FileMentions';
import { hostLabel, localHost } from './machines';
import { useMachines } from './useMachines';
import { useProjects } from './projects/projects';
import { useAccounts } from './connectors/api';

const modeEntries: MenuEntry[] = PERMISSION_MODES.map((m) => ({ value: m.id, label: m.label, secondary: m.blurb }));

export function SessionPickers({ model, mode, account, disabled, onModel, onMode, onAccount }: {
  model: string; mode: PermissionMode | ''; account?: string | null; disabled?: boolean;
  onModel: (model: string) => void; onMode: (mode: PermissionMode) => void;
  /** Shown only when the model's CLI has more than one account. */
  onAccount?: (account: string) => void;
}) {
  const pm = PERMISSION_MODES.find((x) => x.id === mode);
  const accounts = useAccounts(engineOf(model));
  const acct = accounts.find((a) => a.id === account) ?? accounts[0];
  return <div className="flex flex-wrap items-center gap-2">
    <ModelPicker value={model} disabled={disabled} onSelect={onModel} />
    {onAccount && accounts.length > 1 && acct && <Menu label={`${acct.name}, account`} title="Account this chat runs on" disabled={disabled} value={acct.id}
      entries={accounts.map((a) => ({ value: a.id, label: a.name, secondary: a.status.signedIn ? a.status.detail : 'Not signed in', disabled: !a.status.signedIn }))}
      onSelect={onAccount} trigger={<><UserRound size={13} className="text-text-3" aria-hidden /><span>{acct.name}</span></>} />}
    <Menu label={`${pm?.label ?? 'Default permissions'}, permissions`} title="Permissions for the next turn" disabled={disabled} value={pm?.id} entries={modeEntries} onSelect={(v) => onMode(v as PermissionMode)}
      trigger={<><Shield size={13} className="text-text-3" aria-hidden /><span>{pm?.label ?? 'Default permissions'}</span></>} />
  </div>;
}

const RECENT_KEY = 'aw.newSession.recent';
const readRecent = (): string[] => {
  try { const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((p): p is string => typeof p === 'string').slice(0, 8) : []; } catch { return []; }
};
const remoteNote = (host: string) => `${hostLabel(host)} chats can't be started from Canopy yet.`;
const load = (key: string): string => {
  try { return localStorage.getItem(key) ?? ''; } catch { return ''; }
};
const save = (key: string, value: string) => {
  try { localStorage.setItem(key, value); } catch { /* Optional remembered choices. */ }
};
const base = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || path;

export interface NewChatPageProps {
  initialCwd?: string;
  initialHost?: string;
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

export function NewChatPage({ initialCwd, initialHost, onStarted, onCancel, state }: NewChatPageProps) {
  const projectsId = useId();
  const { sessions } = useLiveSessions();
  useMachines();
  // Chats only start on the local machine; other machines are listed but disabled.
  const host = localHost();
  const [defaults] = useState(() => readSettings().sessions);
  const [cwd, setCwd] = useState(() => initialCwd ?? (load('aw.newSession.cwd') || defaults.cwd));
  const [model, setModel] = useState(() => [load('aw.newSession.model'), defaults.model].find(m => MODELS.some(x => x.id === m)) ?? MODELS[0].id);
  const [mode, setMode] = useState<PermissionMode>(() => ([load('aw.newSession.mode'), defaults.permissionMode].find(m => m !== 'bypassPermissions' && PERMISSION_MODES.some(({ id }) => id === m)) as PermissionMode) || 'acceptEdits');
  const [account, setAccount] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState(false);
  const [prompt, setPrompt] = useState('');
  const promptBox = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = promptBox.current;
    if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; }
  }, [prompt]);
  const slash = useSlashPrompts(prompt, setPrompt, promptBox);
  const mentions = useFileMentions(prompt, setPrompt, promptBox, cwd || undefined);
  const [busy, setBusy] = useState(false);
  const starting = useRef(false);
  const [error, setError] = useState('');
  useEffect(() => { if (initialCwd !== undefined) setCwd(initialCwd); }, [initialCwd]);
  // With no remembered folder (first run or after Start fresh), use this PC's project folder.
  const projectFolder = useProjects().projects.find(p => p.isLocal && p.folder)?.folder ?? '';
  useEffect(() => { if (projectFolder) setCwd(c => c || projectFolder); }, [projectFolder]);
  const observed = useMemo(() => Object.values(state?.sessions ?? {}).sort((a, b) => b.last_seen.localeCompare(a.last_seen)), [state]);
  const [recent] = useState(readRecent);
  const cwds = useMemo(() => [...new Set([...recent, ...[...observed, ...sessions].filter(s => s.host === host && s.cwd).map(s => s.cwd!)])], [recent, observed, sessions, host]);
  const branch = observed.find(s => s.host === host && s.cwd === cwd.trim())?.git_branch;
  const canStart = cwd.trim() !== '' && prompt.trim() !== '' && !busy;
  const start = async () => {
    if (!canStart || starting.current) return;
    starting.current = true;
    setBusy(true);
    setError('');
    try {
      const { id } = await createSession({ cwd: cwd.trim(), model, mode, prompt: prompt.trim(), ...(account ? { account } : {}) });
      save('aw.newSession.cwd', cwd.trim());
      save(RECENT_KEY, JSON.stringify([cwd.trim(), ...readRecent().filter(p => p !== cwd.trim())].slice(0, 8)));
      save('aw.newSession.model', model);
      save('aw.newSession.mode', mode);
      onStarted(liveKey(id));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { starting.current = false; setBusy(false); }
  };

  return <section aria-labelledby="new-chat-heading" onKeyDown={e => { if (e.key === 'Escape' && !busy) { e.preventDefault(); onCancel(); } }}
    className="relative isolate flex h-full min-h-0 flex-col overflow-y-auto bg-surface px-4 sm:px-8">
    <LeafBreeze />
    <div className="mx-auto w-full max-w-[880px] pb-16 pt-[26vh]">
      <CanopyMark size={44} sprout className="mb-3 ml-1" />
      <h1 id="new-chat-heading" className="mb-3 px-1 text-[18px] font-medium text-text">What should we work on in {hostLabel(host)}?</h1>
      <form onSubmit={e => { e.preventDefault(); void start(); }} className="cg-glass cg-composer relative rounded-[12px] px-3 pb-2.5 pt-2 transition-[border-color]">
        {slash.menu}{mentions.menu}
        <div className="flex flex-wrap items-center gap-3 text-[12px] text-text-2">
          <div className="flex min-w-0 max-w-[70%] items-center gap-0.5 rounded-[var(--radius-s)] border border-transparent px-1 hover:bg-hover focus-within:border-[var(--accent-text)]">
            <label className="flex min-w-0 items-center gap-1.5 py-1">
              <Folder size={13} aria-hidden className="shrink-0" />
              <input aria-label="Folder" list={projectsId} value={cwd} disabled={busy} onChange={e => setCwd(e.target.value)} placeholder="Choose a folder" autoComplete="off" spellCheck={false}
                size={Math.max(12, Math.min(48, (cwd || '').length))} className="min-w-0 border-0 bg-transparent text-[12px] text-text-2 outline-none placeholder:text-text-3 focus:text-text focus:outline-none focus-visible:outline-none" />
              <datalist id={projectsId}>{cwds.map(path => <option key={path} value={path}>{base(path)}</option>)}</datalist>
            </label>
            <button type="button" aria-label="Browse folders" title="Browse folders on this PC" disabled={busy} onClick={() => setBrowsing(true)}
              className="grid size-6 shrink-0 place-items-center rounded-[var(--radius-s)] text-text-2 hover:bg-hover hover:text-text">
              <FolderOpen size={14} aria-hidden />
            </button>
          </div>
          <span title={branch ? `Last observed branch: ${branch}` : "Uses the folder's current branch."} className="inline-flex min-w-0 items-center gap-1.5 px-1">
            <GitBranch size={13} aria-hidden className="shrink-0" /><span className="truncate">{branch || 'current branch'}</span>
          </span>
        </div>
        <textarea ref={promptBox} {...mentions.props} {...mentions.aria} aria-label="First prompt" autoFocus rows={2} value={prompt} disabled={busy} onChange={e => setPrompt(e.target.value)} placeholder="Ask, build, or describe a task. Type / for saved prompts, @ for files." {...slash.aria}
          onKeyDown={e => { if (e.nativeEvent.isComposing || slash.onKeyDown(e) || mentions.onKeyDown(e)) return; if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void start(); } }}
          className="my-2 block min-h-12 w-full resize-none overflow-hidden border-0 bg-transparent px-1 text-[14.5px] leading-[1.6] text-text placeholder:text-text-3 focus:outline-none focus-visible:outline-none" />
        <div className="flex flex-wrap items-center gap-1.5">
          <SessionPickers model={model} mode={mode} account={account} disabled={busy} onModel={(m) => { if (engineOf(m) !== engineOf(model)) setAccount(null); setModel(m); }} onMode={setMode} onAccount={setAccount} />
          <span className="ml-auto">{slash.saveButton}</span>
          <button type="submit" disabled={!canStart} aria-label={busy ? 'Starting' : 'Send'} title="Send (Enter)"
            className="grid size-8 place-items-center rounded-[var(--radius-s)] bg-[var(--accent-fill)] text-white disabled:opacity-40">
            <ArrowUp size={16} aria-hidden />
          </button>
        </div>
      </form>
      {slash.dialog}
      <FolderBrowser open={browsing} start={cwd.trim()} onClose={() => setBrowsing(false)} onChoose={path => { setCwd(path); setBrowsing(false); }} />
      {mode === 'bypassPermissions' && <p className="mt-2 px-1 text-[12px] text-amber">Full access: the agent can run any command and edit any file in this folder without asking.</p>}
      {initialHost && initialHost !== host && <p className="mt-2 px-1 text-[12px] text-text-2">{remoteNote(initialHost)}</p>}
      {!cwd.trim() && prompt.trim() && <p className="mt-2 px-1 text-[12px] text-amber">Choose a folder to start the chat.</p>}
      {error && <p role="alert" className="mt-2 px-1 text-[13px] text-stale">{error}</p>}
    </div>
  </section>;
}

export function NewSession(p: { open: boolean; initialCwd?: string; onClose: () => void; state: State; onStarted?: (key: string) => void }) {
  if (!p.open) return null;
  return <NewChatPage initialCwd={p.initialCwd} state={p.state} onCancel={p.onClose} onStarted={key => { p.onStarted?.(key); p.onClose(); }} />;
}
