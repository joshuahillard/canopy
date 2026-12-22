import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Gauge, Paperclip, Shield, UserRound, Zap } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { SendButton } from './SendButton';
import { FolderPickButton } from './FolderBrowser';
import { Menu } from './ui';
import { CanopyMark } from './CanopyMark';
import { WorkingDuck } from './mascot/Duck';
import { LeafBreeze } from './LeafBreeze';
import type { MenuEntry } from './ui';
import { EFFORTS, MODELS, PERMISSION_MODES, choosableModel, engineOf } from './models';
import { ModelPicker, projectPrefs, useEngines } from './ModelPicker';
import { TEAM, agentModes, useTeamMe } from './team';
import type { State } from './shared';
import { createSession, liveKey } from './api';
import type { Effort, PermissionMode } from './api';
import { REMEMBERED, readSettings, type AppSettings } from './Settings';
import { useLiveSessions } from './useSession';
import { useSlashPrompts } from './qol/SlashPrompts';
import { useFileMentions } from './qol/FileMentions';
import { hostLabel, localHost } from './machines';
import { useMachines } from './useMachines';
import { composing } from './shortcuts';
import { loadDraft, saveDraft } from './qol/drafts';
import { COMMAND_EVENT } from './useShortcuts';
import { IconButton } from './ui';
import { ComposerAttachments } from './ComposerAttachments';
import { useAttachments } from './useAttachments';
import { useProjects } from './projects/projects';
import { AccountPicker } from './projects/AccountPicker';
import type { WorkspaceAnswer } from './projects/accountRows';
import { useAccounts } from './connectors/api';
import { maskEmail, visibleAccounts } from './connectors/accounts';

const modeEntries: MenuEntry[] = PERMISSION_MODES.map((m) => ({ value: m.id, label: m.label, secondary: m.blurb }));

/** The account Settings picked for new chats on this model's CLI. */
const accountFor = (model: string) => readSettings().sessions.account?.[engineOf(model)] ?? null;

export function SessionPickers({ model, mode, effort, fast, account, disabled, host, cwd, lead, trail, onModel, onMode, onEffort, onFast, onAccount }: {
  model: string; mode: PermissionMode | ''; effort?: Effort | null; fast?: boolean; account?: string | null; disabled?: boolean; host?: string; cwd?: string;
  /** Controls at the left edge of the row (attach), and at the right edge after the model chip (meter, Send). */
  lead?: ReactNode; trail?: ReactNode;
  onModel: (model: string) => void; onMode: (mode: PermissionMode) => void;
  /** Claude models only. */
  onEffort?: (effort: Effort) => void; onFast?: (fast: boolean) => void;
  /** Shown only when the model's CLI has more than one account. */
  onAccount?: (account: string) => void;
}) {
  const pm = PERMISSION_MODES.find((x) => x.id === mode);
  const accounts = visibleAccounts(useAccounts(engineOf(model)));
  const acct = accounts.find((a) => a.id === account) ?? accounts[0];
  useEngines(); // re-renders once the engines load, which fills agentModes in team mode
  const icon = (Icon: LucideIcon) => <Icon size={16} className="shrink-0 text-text-3" aria-hidden />;
  const label = (text: string) => <span className="aw-pick-label truncate">{text}</span>;
  const row = (pickers: ReactNode) => <div className="flex flex-nowrap items-center gap-2">
    {lead}
    <div className="aw-pickers flex min-w-0 flex-1 flex-nowrap items-center gap-2 overflow-hidden">{pickers}</div>
    <ModelPicker value={model} disabled={disabled} host={host} cwd={cwd} onSelect={onModel} />
    {trail}
  </div>;
  if (TEAM) {
    const fixed = PERMISSION_MODES.find((x) => x.id === agentModes[engineOf(model)]);
    return row(fixed && <span title="Set per agent by your admin" className="flex h-[var(--control-h-lg)] items-center gap-1.5 px-2 text-[length:var(--fs-meta)] text-text">{icon(Shield)}{label(fixed.label)}</span>);
  }
  return row(<>
    {onAccount && accounts.length > 1 && acct && <Menu label={`${acct.name}, account`} className="!min-h-[var(--control-h-lg)]" title="Account this chat runs on" disabled={disabled} value={acct.id}
      entries={accounts.map((a) => ({ value: a.id, label: a.name, secondary: !a.status.signedIn ? 'Not signed in' : readSettings().providers?.maskEmails ? maskEmail(a.status.detail) : a.status.detail, disabled: !a.status.signedIn }))}
      onSelect={onAccount} trigger={<>{icon(UserRound)}{label(acct.name)}</>} />}
    {engineOf(model) === 'claude' && onEffort && <Menu label={`${EFFORTS.find((e) => e.id === effort)?.label ?? 'Default'} effort`} className="!min-h-[var(--control-h-lg)]" title="Effort for the next turn" disabled={disabled} value={effort ?? undefined}
      entries={EFFORTS.map((e) => ({ value: e.id, label: e.label }))} onSelect={(v) => onEffort(v as Effort)}
      trigger={<>{icon(Gauge)}{label(EFFORTS.find((e) => e.id === effort)?.label ?? 'Effort')}</>} />}
    {engineOf(model) === 'claude' && onFast && <Menu label={`${fast ? 'Fast' : 'Standard'} speed`} className="!min-h-[var(--control-h-lg)]" title="Speed for the next turn" disabled={disabled} value={fast ? 'fast' : 'standard'}
      entries={[{ value: 'standard', label: 'Standard' }, { value: 'fast', label: 'Fast', secondary: 'Faster output, higher cost' }]} onSelect={(v) => onFast(v === 'fast')}
      trigger={<>{icon(Zap)}{label(fast ? 'Fast' : 'Standard')}</>} />}
    <Menu label={`${pm?.label ?? 'Default permissions'}, permissions`} className="!min-h-[var(--control-h-lg)]" title="Permissions for the next turn" disabled={disabled} value={pm?.id} entries={modeEntries} onSelect={(v) => onMode(v as PermissionMode)}
      trigger={<>{icon(Shield)}{label(pm?.label ?? 'Default permissions')}</>} />
  </>);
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
const isMode = (m: string): m is PermissionMode => PERMISSION_MODES.some(({ id }) => id === m);

/** First choices for a new chat: the last chat's until Settings changes that default (Settings then forgets them).
 *  Full access is never carried over from the last chat, but a Full access default in Settings applies. */
export function newChatChoices(load: (key: string) => string, d: AppSettings['sessions']): { cwd: string; model: string; mode: PermissionMode } {
  const last = load(REMEMBERED.permissionMode);
  return {
    cwd: load(REMEMBERED.cwd) || d.cwd,
    model: [load(REMEMBERED.model), d.model].find(choosableModel) ?? MODELS[0].id,
    mode: last !== 'bypassPermissions' && isMode(last) ? last : isMode(d.permissionMode) ? d.permissionMode : 'acceptEdits',
  };
}

/** The model a new chat in `cwd` starts on: its project's model for the chosen model's engine, else the chosen model. */
export const folderModel = (providers: AppSettings['providers'], cwd: string, chosen: string) => projectPrefs(providers, cwd)?.model?.[engineOf(chosen)] ?? chosen;

export interface NewChatPageProps {
  initialCwd?: string;
  initialPrompt?: string;
  initialHost?: string;
  onStarted: (key: string) => void;
  onCancel: () => void;
  /** Supply the shell snapshot to include observed projects and branch names. */
  state?: State;
}

export interface NewChatRequest { cwd?: string; prompt?: string }

/** Register in the shell effect; return this cleanup from the effect. Pass detail.cwd as initialCwd. */
export function listenForNewChat(onNewChat: (detail: NewChatRequest) => void): () => void {
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<NewChatRequest>).detail;
    onNewChat({ cwd: typeof detail?.cwd === 'string' ? detail.cwd : undefined, prompt: typeof detail?.prompt === 'string' ? detail.prompt : undefined });
  };
  window.addEventListener('canopy:new-chat', listener);
  return () => window.removeEventListener('canopy:new-chat', listener);
}

const DRAFT_KEY = 'new-chat';

export function NewChatPage({ initialCwd, initialPrompt, initialHost, onStarted, onCancel, state }: NewChatPageProps) {
  const projectsId = useId();
  const { sessions } = useLiveSessions();
  useMachines();
  // Chats only start on the local machine; other machines are listed but disabled.
  const host = localHost();
  const [first] = useState(() => newChatChoices(load, readSettings().sessions));
  const [cwd, setCwd] = useState(initialCwd ?? first.cwd);
  // A folder that is a registered Foreman customers workspace asks which account the chat is for; Foreman binds a chat by its folder.
  const [workspace, setWorkspace] = useState<WorkspaceAnswer | null>(null);
  // A folder the page fills in by itself (opened on, passed in, or the project fallback) is looked up; one the user types or picks is not.
  // Send is held while that folder's lookup is pending so a chat cannot start before the picker can ask.
  const [seed, setSeed] = useState(() => (TEAM ? '' : (initialCwd ?? first.cwd).trim()));
  const [looking, setLooking] = useState<string | null>(() => seed || null);
  const seedFolder = (f: string) => { setCwd(f); if (!TEAM && f.trim()) { setSeed(f.trim()); setLooking(f.trim()); } };
  const cwdNow = useRef(cwd);
  cwdNow.current = cwd;
  useEffect(() => {
    if (!seed) return;
    let live = true;
    fetch(`api/projects/foreman-accounts?folder=${encodeURIComponent(seed)}`).then((r) => (r.ok ? r.json() : null)).then((a: WorkspaceAnswer | null) => { if (live && a?.workspace && cwdNow.current.trim() === seed) setWorkspace(a); }).catch(() => {}).finally(() => { if (live) setLooking((l) => (l === seed ? null : l)); });
    return () => { live = false; };
  }, [seed]);
  const [model, setModel] = useState(first.model);
  const [mode, setMode] = useState<PermissionMode>(first.mode);
  const [account, setAccount] = useState<string | null>(() => accountFor(first.model));
  // A saved account that was removed or signed out falls back to the default account, as the picker shows.
  const runAs = visibleAccounts(useAccounts(engineOf(model))).find((a) => a.id === account && a.status.signedIn)?.id;
  const engine = engineOf(model);
  useEffect(() => { setAccount(accountFor(model)); }, [engine]); // eslint-disable-line react-hooks/exhaustive-deps
  const [effort, setEffort] = useState<Effort | null>(null);
  const [fast, setFast] = useState(false);
  const [prompt, setPrompt] = useState(initialPrompt ?? loadDraft(DRAFT_KEY));
  useEffect(() => { saveDraft(DRAFT_KEY, prompt); }, [prompt]);
  const promptBox = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = promptBox.current;
    if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; }
  }, [prompt]);
  const slash = useSlashPrompts(prompt, setPrompt, promptBox);
  const mentions = useFileMentions(prompt, setPrompt, promptBox, cwd || undefined);
  const att = useAttachments('');
  const fileRef = useRef<HTMLInputElement>(null);
  const [dropOver, setDropOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const starting = useRef(false);
  const [error, setError] = useState('');
  useEffect(() => { if (initialCwd !== undefined) seedFolder(initialCwd); }, [initialCwd]); // eslint-disable-line react-hooks/exhaustive-deps
  // With no remembered folder (first run or after Start fresh), use this PC's project folder, skipping archived ones.
  const { projects } = useProjects();
  const projectFolder = projects.find(p => p.isLocal && p.folder && !p.archived)?.folder ?? '';
  useEffect(() => { if (projectFolder && !cwdNow.current) seedFolder(projectFolder); }, [projectFolder]); // eslint-disable-line react-hooks/exhaustive-deps
  // The chosen folder's project can set its own model for this engine in Settings > Providers; other folders get the model chosen here.
  const chosen = useRef(first.model);
  useEffect(() => { setModel(folderModel(readSettings().providers, cwd.trim(), chosen.current)); }, [cwd]);
  // Team: the remembered model's agent may be turned off by the admin; fall back to the first enabled agent.
  const { engines } = useEngines();
  useEffect(() => {
    if (TEAM && engines.length && !engines.some((e) => e.id === engineOf(model))) setModel(engines[0].models[0]?.id ?? model);
  }, [engines, model]);
  const me = useTeamMe();
  const readOnly = TEAM && me?.can.startSession === false;
  const observed = useMemo(() => Object.values(state?.sessions ?? {}).sort((a, b) => b.last_seen.localeCompare(a.last_seen)), [state]);
  const [recent] = useState(readRecent);
  const cwds = useMemo(() => [...new Set([...recent, ...[...observed, ...sessions].filter(s => s.host === host && s.cwd).map(s => s.cwd!)])], [recent, observed, sessions, host]);
  const attOk = !att.busy && !att.hasError && att.items.every((i) => i.state === 'ready');
  const canStart = (TEAM || cwd.trim() !== '') && (prompt.trim() !== '' || att.readyIds().length > 0) && attOk && !busy && !readOnly && !workspace && !(looking !== null && cwd.trim() === looking);
  const start = async () => {
    if (!canStart || starting.current) return;
    starting.current = true;
    setBusy(true);
    setError('');
    try {
      const { id } = await createSession({ cwd: cwd.trim(), model, mode, prompt: prompt.trim(), ...(att.readyIds().length ? { attachments: att.readyIds() } : {}), ...(engineOf(model) === 'claude' ? { ...(effort ? { effort } : {}), ...(fast ? { fast } : {}) } : {}), ...(runAs ? { account: runAs } : {}) });
      att.clearReady();
      saveDraft(DRAFT_KEY, '');
      save(REMEMBERED.cwd, cwd.trim());
      save(RECENT_KEY, JSON.stringify([cwd.trim(), ...readRecent().filter(p => p !== cwd.trim())].slice(0, 8)));
      save(REMEMBERED.model, chosen.current);
      save(REMEMBERED.permissionMode, mode);
      onStarted(liveKey(id));
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { starting.current = false; setBusy(false); }
  };
  const startRef = useRef(start);
  startRef.current = start;
  useEffect(() => {
    const onCommand = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (id === 'session.send') void startRef.current();
    };
    window.addEventListener(COMMAND_EVENT, onCommand);
    return () => window.removeEventListener(COMMAND_EVENT, onCommand);
  }, []);

  // A portaled dialog (the folder browser) bubbles its keys here through React; its Escape closes only the dialog.
  return <section aria-labelledby="new-chat-heading" onKeyDown={e => { if (e.key === 'Escape' && !busy && e.currentTarget.contains(e.target as Node) && !composing(e.nativeEvent)) { e.preventDefault(); onCancel(); } }}
    className="relative isolate flex h-full min-h-0 flex-col overflow-y-auto bg-surface px-4 sm:px-8">
    <div className="dg-field-pin !absolute inset-x-0 top-0" aria-hidden><div className="dg-field" /></div>
    <LeafBreeze />
    <div className="relative z-[1] mx-auto w-full max-w-[var(--chat-col)] pb-16 pt-[26vh]">
      <CanopyMark size={44} sprout className="mb-3 ml-1" />
      <h1 id="new-chat-heading" className="mb-3 px-1 text-[length:var(--fs-name)] font-medium text-text">What should we work on?</h1>
      <ComposerAttachments placement="outside" items={att.items} alert={att.alert} onRemove={att.remove} onRetry={att.retry} cursorImageWarning={engineOf(model) === 'cursor' && att.items.some((i) => i.kind === 'image' && i.state === 'ready')} />
      <form onSubmit={e => { e.preventDefault(); void start(); }} className={`cg-glass cg-composer aw-composer relative rounded-[var(--radius-m)] px-3 pb-2.5 pt-2 transition-[border-color] ${dropOver ? 'aw-att-drop' : ''}`}
        onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropOver(true); } }}
        onDragLeave={() => setDropOver(false)}
        onDrop={e => { e.preventDefault(); setDropOver(false); if (e.dataTransfer.files.length) void att.addFiles(e.dataTransfer.files); }}>
        <div className="aw-att-drop-hint">Drop files to attach</div>
        {slash.menu}{mentions.menu}
        <div className="flex flex-wrap items-center gap-3 text-[length:var(--fs-meta)] text-text">
          <div className="flex min-w-0 max-w-[70%] items-center gap-0.5 rounded-[var(--radius-s)] border border-transparent px-1 hover:bg-hover focus-within:border-[var(--accent-text)]">
            <label title={hostLabel(host)} className="flex min-w-0 items-center gap-1.5 py-1">
              {!TEAM && <WorkingDuck cwd={cwd} host={host} waddle={false} />}
              <input aria-label={TEAM ? 'Repository URL' : 'Folder'} list={projectsId} value={cwd} disabled={busy} onChange={e => setCwd(e.target.value)} placeholder={TEAM ? 'Repo URL (optional)' : 'Choose a folder'} autoComplete="off" spellCheck={false}
                size={TEAM ? 56 : Math.max(12, Math.min(48, (cwd || '').length))} className="min-w-0 border-0 bg-transparent text-[length:var(--fs-meta)] text-text outline-none placeholder:text-text-3 focus:outline-none focus-visible:outline-none" />
              <datalist id={projectsId}>{cwds.map(path => <option key={path} value={path}>{base(path)}</option>)}</datalist>
            </label>
            {!TEAM && <FolderPickButton start={cwd} disabled={busy} onChoose={setCwd} />}
          </div>
        </div>
        <ComposerAttachments placement="inside" items={att.items} alert={att.alert} onRemove={att.remove} onRetry={att.retry} cursorImageWarning={engineOf(model) === 'cursor' && att.items.some((i) => i.kind === 'image' && i.state === 'ready')} />
        <input ref={fileRef} type="file" className="sr-only" multiple onChange={e => { if (e.target.files?.length) void att.addFiles(e.target.files); e.target.value = ''; }} />
        <textarea ref={promptBox} {...mentions.props} {...mentions.aria} aria-label="First prompt" autoFocus={!document.querySelector('.aw-tour')} rows={2} value={prompt} disabled={busy} onChange={e => setPrompt(e.target.value)} onPaste={att.onPaste} placeholder="Ask or build. / prompts, @ files" {...slash.aria}
          onKeyDown={e => { if (composing(e.nativeEvent) || slash.onKeyDown(e) || mentions.onKeyDown(e)) return; if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void start(); } }}
          className="my-2 block min-h-12 w-full resize-none overflow-hidden border-0 bg-transparent px-1 text-[length:var(--fs-title)] leading-[1.6] text-text placeholder:text-text-3 focus:outline-none focus-visible:outline-none" />
        <SessionPickers model={model} mode={mode} account={account} disabled={busy} host={host} cwd={cwd.trim()} onModel={(m) => { chosen.current = m; setModel(m); }} onMode={setMode} effort={effort} fast={fast} onEffort={setEffort} onFast={setFast} onAccount={setAccount}
          lead={<><IconButton icon={Paperclip} label="Attach files" onClick={() => fileRef.current?.click()} />{!TEAM && slash.saveButton}</>}
          trail={<SendButton type="submit" disabled={!canStart} label={busy ? 'Starting' : 'Send'} title="Send (Enter)" />} />
      </form>
      {slash.dialog}
      {mode === 'bypassPermissions' && <p className="mt-2 px-1 text-[length:var(--fs-meta)] text-amber">Full access: the agent can run any command and edit any file in this folder without asking.</p>}
      {initialHost && initialHost !== host && <p className="mt-2 px-1 text-[length:var(--fs-meta)] text-text">{remoteNote(initialHost)}</p>}
      {!TEAM && !cwd.trim() && prompt.trim() && <p className="mt-2 px-1 text-[length:var(--fs-meta)] text-amber">Choose a folder to start the chat.</p>}
      {readOnly && <p className="mt-2 px-1 text-[length:var(--fs-meta)] text-text-2">Your role can read chats but not start them.</p>}
      {error && <p role="alert" className="mt-2 px-1 text-[length:var(--fs-body)] text-stale">{error}</p>}
    </div>
    {workspace?.workspace && <AccountPicker root={workspace.root} accounts={workspace.accounts} sessions={sessions.filter((x) => x.host === host)}
      onPick={(folder) => { setCwd(folder); setWorkspace(null); }} onCancel={() => { setWorkspace(null); onCancel(); }} />}
  </section>;
}

export function NewSession(p: { open: boolean; initialCwd?: string; onClose: () => void; state: State; onStarted?: (key: string) => void }) {
  if (!p.open) return null;
  return <NewChatPage initialCwd={p.initialCwd} state={p.state} onCancel={p.onClose} onStarted={key => { p.onStarted?.(key); p.onClose(); }} />;
}
