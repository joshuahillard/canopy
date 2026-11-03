import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Activity, Archive, CheckCheck, ChevronRight, PanelLeftClose, PanelLeftOpen, Folder, FolderPlus, GitBranch, Hand, Inbox, KanbanSquare, MessagesSquare, MoreHorizontal, Pin, Plus, Search, Settings } from 'lucide-react';
import { IconButton } from './ui';
import { leafFade, leafIn, leafSpring, leafStagger } from './ui/motion';
import { CanopyMark, CanopyWordmark } from './CanopyMark';
import { trayStep } from './workingTray';
import { Shimmer } from './ui/Shimmer';
import type { State } from './shared';
import type { CurrentTool, SessionStatus } from '../../shared/types';
import { fmtElapsed, sessionTitle } from './sessions';
import { archiveSession, deleteChatForever, HandoffError, liveKey, renameSession, sessionHandoff, unarchiveSession } from './api';
import type { LiveSessionInfo } from './api';
import { useListSettled, useLiveSessions, useTitles } from './useSession';
import { dashboardActivity, holdWorking, isWorking, statusWorking } from './numbers';
import { WorkingDuck } from './mascot/Duck';
import { useEngines } from './ModelPicker';
import { engineColor, engineOf, modelInfo } from './models';
import { BrandLogo, logoFor } from './logos';
import { useConnectors } from './connectors/api';
import { ConnectorIcon } from './connectors/ConnectorIcon';
import { openBoard, useBoardRoute } from './board/route'; // board lane
import { openHealth, useHealthRoute } from './healthRoute';
import { hostColor, hostLabel, hostNames, localHost, useMachines } from './machines';
import { useProjects } from './projects/projects';
import { inFolder } from './projects/folder';
import type { ServerProject } from './projects/projects';
import { ArchivedProjects, ProjectRow } from './projects/ProjectRow';
import { NewProject } from './projects/NewProject';
import { MarkBadges, MarkMenuItems, MarksNav, TagEditor } from './qol/MarkUI';
import { markFilter, moveMark, setMark, STARRED_FILTER, TAG_FILTER, useChatMarks } from './qol/chatMarks';
import { BulkBar, useChatSelection } from './qol/BulkBar';
import { AGE_OPTIONS, asAge, filterByAge, filterByQuery } from './listFilter';
import { Toast, type ToastMessage } from './Toast';
import { AttentionBubble } from './AttentionBubble';
import { byLast } from './chatOrder';
import { WINDOW_MIN, windowRows } from './chatWindow';
import { ChatFilterMenu, NO_FILTER, type ChatFilter } from './ChatFilterMenu';
import { isUnread, MARK_ALL_EVENT, markAllSeen, moveSeen, useSeen } from './qol/unread';

export { NewSession as NewSessionDialog } from './NewSession';

interface Row {
  key: string; title: string; host: string; project: string; cwd: string;
  model: string | null; branch: string | null; tool: CurrentTool | null;
  status: SessionStatus; last: number; since: number; started: number; live?: LiveSessionInfo; archived?: boolean;
  /** No message from Josh yet; these stay out of the list and live in tabs. */
  empty?: boolean;
  /** A run started by a script (claude -p), not a chat Josh typed into. */
  headless?: boolean;
}

const baseName = (cwd: string) => cwd.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || cwd || 'Unknown project';
const dayStart = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
const DAY = 86400000;

/** A chat the sidebar lists: it has a prompt or any activity, or it is the chat open now (by hook key or Canopy live key). */
export const isListed = (r: { key: string; empty?: boolean; live?: { id: string } }, openKey?: string | null) =>
  !r.empty || (!!openKey && (r.key === openKey || (!!r.live && liveKey(r.live.id) === openKey)));

type ActivityChat = ReturnType<typeof dashboardActivity>['chats'][number];
/** Activity for the visible listed chats that have a working agent (parent or subagent) in the last 30 minutes, with its count.
 *  The sidebar's Working list and Home's headline both use this, so their chat counts match. */
export function workingChats(visible: { key: string; empty?: boolean; status: string }[], chats: ActivityChat[], now: number) {
  const listed = new Set(visible.filter((r) => isListed(r)).map((r) => r.key));
  return chats.filter((c) => listed.has(c.key))
    .map((c) => ({ key: c.key, agents: [{ status: c.status, last_seen: new Date(c.last).toISOString() }, ...c.subagents].filter((w) => isWorking(w, now)).length }))
    .filter((c) => c.agents > 0);
}

export function mergeLive(state: State, lives: LiveSessionInfo[], titles: Record<string, string> = {}): Row[] {
  const statuses = new Map(dashboardActivity(state, lives).chats.map(chat => [chat.key, chat.status as SessionStatus]));
  const rows = new Map<string, Row>();
  const byClaudeId = new Map<string, string>();
  for (const s of Object.values(state.sessions)) {
    const last = Date.parse(s.last_seen);
    rows.set(s.key, {
      key: s.key, title: titles[s.key] ?? sessionTitle(s), host: s.host, project: s.content_project ?? s.project ?? 'Unknown project', cwd: s.cwd ?? '',
      model: s.model, branch: s.git_branch ?? null, tool: s.current_tool, status: statuses.get(s.key)!, last,
      since: Date.parse(s.ask_at ?? s.started) || last,
      started: Date.parse(s.started) || last,
      // Blank Stop messages (a hook round-trip test) are not activity; a tool call is, even without text.
      headless: !!(s as { headless?: boolean }).headless,
      empty: (s as { empty?: boolean }).empty ?? (!s.ask?.trim() && !s.trail.some((t) => t.kind !== 'start' && t.kind !== 'end' && (t.kind === 'tool' || t.text?.trim()))),
    });
    if (s.session_id) byClaudeId.set(`${s.host}:${s.session_id}`, s.key);
  }
  for (const live of lives) {
    const hookKey = live.claudeSessionId ? byClaudeId.get(`${live.host}:${live.claudeSessionId}`) : undefined;
    const hook = hookKey ? rows.get(hookKey) : undefined;
    const key = hook?.key ?? liveKey(live.id);
    rows.set(key, {
      key,
      title: (live.renamed && live.title) || titles[key] || live.title || hook?.title || 'New session',
      host: live.host,
      project: hook?.project ?? baseName(live.cwd),
      cwd: live.cwd,
      model: live.model ?? hook?.model ?? null,
      branch: hook?.branch ?? null,
      tool: hook?.tool ?? null,
      status: statuses.get(key)!,
      last: Math.max(Date.parse(live.updated), hook?.last ?? 0),
      since: hook?.since ?? Date.parse(live.updated),
      started: hook?.started ?? (Date.parse(live.created) || Date.parse(live.updated)),
      live,
      archived: live.archived,
      headless: hook?.headless ?? false,
      empty: hook?.empty ?? false,
    });
  }
  // A chat whose stop event never arrived stays "working"; treat it as idle after 30 quiet minutes.
  const quiet = Date.now() - 30 * 60_000;
  for (const r of rows.values()) if (r.status === 'working' && r.last < quiet) r.status = 'idle';
  return [...rows.values()].sort((a, b) => b.last - a.last);
}

/** Cuts a working-tray line at the last space or path separator at or before `max`; a word is split only when the head has no break.
 * The line clamp is only a backstop. */
function wordCut(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max + 1);
  const at = Math.max(head.lastIndexOf(' '), head.lastIndexOf('\\'), head.lastIndexOf('/'));
  return `${text.slice(0, at > 0 ? at : max).trimEnd()}…`;
}

/** A path wraps after a separator, never inside a folder name. */
const breakable = (text: string): ReactNode => text.split(/(?<=[\\/])/).map((part, i, all) => <Fragment key={i}>{part}{i < all.length - 1 && <wbr />}</Fragment>);

function ago(last: number, now: number): string {
  const s = Math.max(0, now - last) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (dayStart(last) === dayStart(now) || s < DAY / 1000) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  if (dayStart(last) === dayStart(now) - DAY) return 'Yesterday';
  return new Date(last).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** "claude-opus-5-5[1m]" -> "Opus 5.5", "gpt-6.1-sol" -> "GPT-6.1 Sol"; unknown ids pass through. */
export function modelLabel(model: string | null): string {
  if (!model) return 'Claude';
  const known = modelInfo(model);
  if (known) return known.label;
  const m = model.replace(/^claude-/, '').replace(/\[.*\]$/, '');
  const hit = /^(opus|sonnet|haiku|fable)-(\d+)(?:-(\d+))?/i.exec(m);
  if (!hit) return m;
  return `${hit[1][0].toUpperCase()}${hit[1].slice(1).toLowerCase()} ${hit[2]}${hit[3] ? `.${hit[3]}` : ''}`;
}

function ModelLogo({ model }: { model: string | null }) {
  return <BrandLogo kind={logoFor(model)} size={12} />;
}

interface Project { id: string; name: string; host?: string; match?: string; sp?: ServerProject }
const PROJECTS_KEY = 'canopy.projects';
const FOLDERS_KEY = 'canopy.folders';
const ARCHIVED_KEY = 'canopy.archived';
const DELETED_KEY = 'canopy.deleted';
const FOLDER_OF_KEY = 'canopy.folderOf';
const readJson = <T,>(key: string, fallback: T): T => {
  try { return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? fallback; } catch { return fallback; }
};
const FILTER_KEY = 'canopy.filter';
const AGE_KEY = 'canopy.listAge';
const CHAT_FILTER_KEY = 'canopy.chatFilter';
const loadProjects = (): Project[] => {
  try { return JSON.parse(localStorage.getItem(PROJECTS_KEY) ?? '') as Project[]; } catch { return []; }
};
const inProject = (r: Row, p: Project) => {
  if (!p.host) return `${r.project} ${r.cwd}`.toLowerCase().includes((p.match ?? p.name).toLowerCase());
  const mapped = p.sp?.folders?.[r.host];
  if (p.sp?.folders && mapped !== undefined) return inFolder(r.cwd, mapped);
  return r.host === p.host && (!p.sp?.folder || inFolder(r.cwd, p.sp.folder));
};

const itemCls = 'flex h-7 w-full items-center rounded-[4px] px-2 text-left text-[13px] text-text-2 hover:bg-hover hover:text-text';
const navCls = 'flex h-[30px] w-full items-center gap-2 rounded-[var(--radius-s)] px-2 text-left text-[13px] hover:bg-hover';

const statusColor = (status: SessionStatus) => {
  if (status === 'working') return 'var(--working)';
  if (status === 'waiting') return 'var(--waiting)';
  if (status === 'stale') return 'var(--stale)';
  return 'var(--text-3)';
};

function statusLabel(status: SessionStatus): string {
  if (status === 'working') return 'Working';
  if (status === 'waiting') return 'Waiting';
  if (status === 'stale') return 'Stale';
  return 'Idle';
}

function rowWorker(r: Row) {
  return {
    status: r.status,
    last_seen: new Date(r.last).toISOString(),
    updated: r.live?.updated,
    started: r.live?.updated,
  };
}

function machineReachLabel(host: string, engines: { hosts?: Record<string, { ok: boolean }> } | null, rows: Row[]): string {
  const info = engines?.hosts?.[host];
  if (!info) return 'No data';
  if (!info.ok) return 'Offline';
  const onHost = rows.filter((r) => r.host === host);
  if (onHost.some((r) => isWorking(rowWorker(r)))) return 'Online';
  return 'Idle';
}

function machineReachDot(host: string, engines: { hosts?: Record<string, { ok: boolean }> } | null, rows: Row[]): string {
  const label = machineReachLabel(host, engines, rows);
  if (label === 'Online') return 'var(--done)';
  if (label === 'Offline') return 'var(--stale)';
  if (label === 'Idle') return 'var(--text-3)';
  return 'var(--border)';
}

function useOutside(ref: React.RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) close(); };
    document.addEventListener('mousedown', down);
    return () => document.removeEventListener('mousedown', down);
  }, []);
}

function menuKeys(ref: React.RefObject<HTMLElement | null>, close: () => void) {
  return (e: KeyboardEvent) => {
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
    }
  };
}

interface ChatFolder { id: string; name: string; open: boolean }

function DeleteConfirm(p: { title: string; onConfirm: () => void; onCancel: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const cancel = useRef(p.onCancel);
  cancel.current = p.onCancel;
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[data-cancel]')?.focus();
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) cancel.current(); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); cancel.current(); return; }
    if (e.key !== 'Tab') return;
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('button') ?? []);
    const k = items.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    items[(k + (e.shiftKey ? items.length - 1 : 1)) % items.length]?.focus();
  };
  return (
    <motion.div
      ref={ref}
      role="alertdialog"
      aria-modal="true"
      onKeyDown={onKey}
      aria-labelledby="delete-chat-label"
      aria-describedby="delete-chat-title"
      variants={reduce ? { hidden: { opacity: 0 }, shown: { opacity: 1 }, exit: { opacity: 0 } } : leafIn}
      initial="hidden"
      animate="shown"
      exit="exit"
      className="aw-delete-bubble glass"
    >
      <p id="delete-chat-label" className="m-0 text-text-2">Delete this chat forever? It is gone for good and cannot be undone.</p>
      <p id="delete-chat-title" className="aw-delete-bubble__title">{p.title}</p>
      <div className="aw-delete-bubble__actions">
        <button type="button" data-cancel className="nk-btn nk-btn-ghost" onClick={p.onCancel}>Cancel</button>
        <button type="button" className="nk-btn nk-btn-danger" onClick={p.onConfirm}>Delete forever</button>
      </div>
    </motion.div>
  );
}

function HandoffConfirm(p: { folder: string; onMove: () => void; onCancel: () => void; busy?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const cancel = useRef(p.onCancel);
  cancel.current = p.onCancel;
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[data-cancel]')?.focus();
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) cancel.current(); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);
  return (
    <motion.div ref={ref} role="alertdialog" aria-modal="true" aria-labelledby="handoff-label"
      variants={reduce ? { hidden: { opacity: 0 }, shown: { opacity: 1 }, exit: { opacity: 0 } } : leafIn}
      initial="hidden" animate="shown" exit="exit" className="aw-delete-bubble glass">
      <p id="handoff-label" className="m-0 text-[13px] text-text-2">{p.folder} has no GitHub remote. Move the chat without staging the files?</p>
      <div className="aw-delete-bubble__actions">
        <button type="button" data-cancel className="nk-btn nk-btn-ghost" disabled={p.busy} onClick={p.onCancel}>Cancel</button>
        <button type="button" className="nk-btn nk-btn-danger" disabled={p.busy} onClick={p.onMove}>{p.busy ? 'Moving' : 'Move anyway'}</button>
      </div>
    </motion.div>
  );
}

function Menu(p: {
  live?: LiveSessionInfo; folders: ChatFolder[]; folderId?: string; archived: boolean; onArchive: (archived: boolean) => void;
  onMove: (folderId: string | null) => void; onClose: (refocus?: boolean) => void; onRename: () => void; onRequestDelete: () => void;
  chatKey: string; onTags: () => void;
  handoffTargets?: string[]; handoffErr?: string | null; handoffBusy?: boolean; onHandoff?: (to: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => p.onClose(), [p.onClose]);
  useOutside(ref, () => p.onClose(false));
  useEffect(() => {
    const onEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
    };
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [close]);
  const live = p.live;
  const move = (id: string | null) => { p.onClose(false); p.onMove(id); };
  return (
    <div ref={ref} role="menu" aria-label="Chat actions" onKeyDown={menuKeys(ref, close)} className="glass absolute right-2 top-8 z-20 w-56 rounded-[8px] p-1">
      <button type="button" role="menuitem" className={itemCls} onClick={() => { p.onClose(false); p.onRename(); }}>Rename</button>
      <MarkMenuItems chatKey={p.chatKey} onClose={(refocus) => p.onClose(refocus)} onTags={p.onTags} />
      <div className="my-1 h-px bg-border" role="separator" />
      {p.folders.filter((f) => f.id !== p.folderId).map((f) => (
        <button key={f.id} type="button" role="menuitem" className={`${itemCls} gap-2`} onClick={() => move(f.id)}>
          <Folder size={14} aria-hidden /> <span className="truncate">Move to {f.name}</span>
        </button>
      ))}
      {p.folderId && <button type="button" role="menuitem" className={itemCls} onClick={() => move(null)}>Take out of folder</button>}
      {!p.folders.length && <span className="block px-2 py-1 text-[12px] text-text-3">Make a folder to sort chats</span>}
      {!!p.handoffTargets?.length && (
        <>
          <div className="my-1 h-px bg-border" role="separator" />
          {p.handoffTargets.map((h) => (
            <button key={h} type="button" role="menuitem" disabled={p.handoffBusy} className={itemCls} onClick={() => p.onHandoff?.(h)}>
              Continue on {hostLabel(h)}
            </button>
          ))}
        </>
      )}
      {p.handoffErr && <p role="alert" className="px-2 py-1 text-[12px]" style={{ color: 'var(--stale)' }}>{p.handoffErr}</p>}
      <button type="button" role="menuitem" className={itemCls} onClick={() => { p.onClose(false); p.onArchive(!p.archived); }}>{p.archived ? 'Unarchive' : 'Archive'}</button>
      <div className="my-1 h-px bg-border" role="separator" />
      <button type="button" role="menuitem" className={`${itemCls} text-[var(--stale)]`} onClick={() => { p.onClose(false); p.onRequestDelete(); }}>Delete</button>
    </div>
  );
}

function ProjectMenu(p: { project: Project; onClose: () => void; onRename: () => void; onRemove?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useOutside(ref, p.onClose);
  return (
    <div ref={ref} role="menu" aria-label="Project actions" onKeyDown={menuKeys(ref, p.onClose)} className="glass absolute right-1 top-8 z-20 w-36 rounded-[8px] p-1">
      <button type="button" role="menuitem" className={itemCls} onClick={() => { p.onClose(); p.onRename(); }}>Rename</button>
      {p.onRemove && <button type="button" role="menuitem" className={itemCls} onClick={() => { p.onClose(); p.onRemove?.(); }}>Remove</button>}
    </div>
  );
}

function arrowNav(root: React.RefObject<HTMLElement | null>) {
  return (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.defaultPrevented) return;
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
    const navs = Array.from(root.current?.querySelectorAll<HTMLElement>('[data-nav]') ?? []);
    const i = navs.indexOf(e.target as HTMLElement);
    if (i < 0 || !keys.includes(e.key)) return;
    e.preventDefault();
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? navs.length - 1 : i + (e.key === 'ArrowDown' ? 1 : -1);
    navs[next]?.focus();
  };
}

function Count({ n, tone }: { n: number; tone?: string }) {
  if (!n) return null;
  return <span className="ml-auto text-[12px] tabular-nums" style={{ color: tone ?? 'var(--text-3)' }}>{n}</span>;
}

export function Sidebar(p: {
  state: State;
  /** The first server state has arrived. */
  ready: boolean;
  now: number;
  activeKey: string | null;
  home: boolean;
  settingsOpen?: boolean;
  searchKeys?: string;
  onHome: () => void;
  onOpen: (key: string) => void;
  onNewChat: () => void;
  onSearch: () => void;
  navOpen?: boolean;
  listOpen?: boolean;
  navRail?: boolean;
  navPinned?: boolean;
  navCollapsed?: boolean;
  onExpandNav?: () => void;
  onPinNav?: () => void;
  listDrawer?: boolean;
  listDrawerOpen?: boolean;
  onCollapseNav?: () => void;
  onCollapseList?: () => void;
  listFilter: string;
  onListFilter: (filter: string) => void;
  onSettings: () => void;
  footer?: ReactNode;
}) {
  const { sessions: lives, refresh } = useLiveSessions();
  const { data: enginesData } = useEngines();
  const reduce = useReducedMotion();
  const [query, setQuery] = useState('');
  const [age, setAge] = useState(() => asAge(localStorage.getItem(AGE_KEY)));
  const [chatFilter, setChatFilter] = useState<ChatFilter>(() => { try { return { ...NO_FILTER, ...JSON.parse(localStorage.getItem(CHAT_FILTER_KEY) ?? '{}') }; } catch { return NO_FILTER; } });
  useEffect(() => { localStorage.setItem(AGE_KEY, age); }, [age]);
  useEffect(() => { localStorage.setItem(CHAT_FILTER_KEY, JSON.stringify(chatFilter)); }, [chatFilter]);
  const [filter, setFilterState] = useState(() => p.listFilter ?? localStorage.getItem(FILTER_KEY) ?? 'all');
  useEffect(() => { setFilterState(p.listFilter); }, [p.listFilter]);
  const setFilter = (id: string) => {
    setFilterState(id);
    p.onListFilter(id);
  };
  const [projects, setProjects] = useState<Project[]>(loadProjects);
  const [adding, setAdding] = useState(false);
  const [newProject, setNewProject] = useState(false);
  const [projectMenu, setProjectMenu] = useState<string | null>(null);
  const [renamingProject, setRenamingProject] = useState<string | null>(null);
  const [menuKey, setMenuKey] = useState<string | null>(null);
  const [handoffErr, setHandoffErr] = useState<string | null>(null);
  const [handoffBusy, setHandoffBusy] = useState(false);
  const [handoffConfirm, setHandoffConfirm] = useState<{ key: string; to: string; folder: string } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [tagging, setTagging] = useState<string | null>(null);
  const marks = useChatMarks();
  const seen = useSeen();
  const tileOrder = () => navKeysRef.current;
  const navKeysRef = useRef<string[]>([]);
  // Roving tabindex: the chat list is one Tab stop, on the row last focused.
  const [rovingKey, setRovingKey] = useState<string | null>(null);
  const pendingFocus = useRef<string | null>(null);
  // Windowing: the scroll box, the loose list inside it, measured row strides and the visible span.
  const scrollRef = useRef<HTMLDivElement>(null);
  const looseRef = useRef<HTMLDivElement>(null);
  const heights = useRef(new Map<string, number>()).current;
  const [view, setView] = useState({ top: 0, height: 800 });
  const [, setMeasured] = useState(0);
  // A Canopy chat is keyed live:<id> until its first hook arrives; carry marks over to the hook key.
  useEffect(() => {
    for (const live of lives) {
      const from = liveKey(live.id);
      if ((!marks[from] && seen.at[from] === undefined) || !live.claudeSessionId) continue;
      const hookKey = Object.values(p.state.sessions).find((s) => s.host === live.host && s.session_id === live.claudeSessionId)?.key;
      if (hookKey) { moveMark(from, hookKey); moveSeen(from, hookKey); }
    }
  }, [lives, p.state.sessions, marks, seen]);
  const [draft, setDraft] = useState('');
  const [folders, setFolders] = useState<ChatFolder[]>(() => readJson(FOLDERS_KEY, []));
  const [folderOf, setFolderOf] = useState<Record<string, string>>(() => readJson(FOLDER_OF_KEY, {}));
  const [folderEdit, setFolderEdit] = useState<string | null>(null);
  const [folderMenu, setFolderMenu] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const titles = useTitles();
  const navRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLElement>(null);

  useEffect(() => { localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects)); }, [projects]);
  useEffect(() => { localStorage.setItem(FILTER_KEY, filter); }, [filter]);

  useEffect(() => { localStorage.setItem(FOLDERS_KEY, JSON.stringify(folders)); }, [folders]);
  useEffect(() => { localStorage.setItem(FOLDER_OF_KEY, JSON.stringify(folderOf)); }, [folderOf]);
  const [deleteKey, setDeleteKey] = useState<string | null>(null);
  const [deletedKeys, setDeletedKeys] = useState<Record<string, true>>(() =>
    Object.fromEntries(readJson<string[]>(DELETED_KEY, []).map((k) => [k, true] as const)));
  useEffect(() => { localStorage.setItem(DELETED_KEY, JSON.stringify(Object.keys(deletedKeys))); }, [deletedKeys]);
  const [archivedKeys, setArchivedKeys] = useState<Record<string, true>>(() => readJson(ARCHIVED_KEY, {}));
  useEffect(() => { localStorage.setItem(ARCHIVED_KEY, JSON.stringify(archivedKeys)); }, [archivedKeys]);
  const listSettled = useListSettled();
  const machinesLoaded = useMachines().loaded;
  const serverProjects = useProjects();
  // Rows, counts, the machine list and the working tray wait for every input that decides them, so the first list drawn is the final one.
  const ready = p.ready && listSettled && machinesLoaded && serverProjects.loaded;
  // Chats keep their place: mergeLive sorts by recent activity (Home needs that), the list sorts by start time.
  const all = useMemo(() => !ready ? [] : byLast(mergeLive(p.state, lives, titles))
    .filter((r) => !deletedKeys[r.key] && (isListed(r, p.activeKey) || !!marks[r.key]?.pinned))
    .map((r) => ({ ...r, archived: !!(r.archived || archivedKeys[r.key]) })), [ready, p.state, lives, titles, archivedKeys, deletedKeys, p.activeKey, marks]);
  // Headless runs are not chats: they never reach the list, the working tray or the counts.
  const rows = useMemo(() => all.filter((r) => !r.archived && !r.headless), [all]);
  useEffect(() => {
    const markAll = () => markAllSeen(Object.fromEntries(all.map((r) => [r.key, r.last])));
    window.addEventListener(MARK_ALL_EVENT, markAll);
    return () => window.removeEventListener(MARK_ALL_EVENT, markAll);
  }, [all]);
  const archived = useMemo(() => all.filter((r) => r.archived && !r.headless), [all]);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastId = useRef(0);
  const notify = (text: string, undo?: () => void) => setToast({ id: ++toastId.current, text, undo });
  const setArchived = (r: Row, on: boolean, quiet = false) => {
    if (on && !quiet) notify('Chat archived', () => setArchived(r, false));
    setArchivedKeys((m) => {
      const next = { ...m };
      if (on) next[r.key] = true; else delete next[r.key];
      return next;
    });
    if (r.live && r.live.archived !== on) (on ? archiveSession(r.live.id) : unarchiveSession(r.live.id)).catch((e) => console.error(e)).finally(refresh);
  };
  // Chats with any working agent, parent or subagent, in the last 30 minutes: the same rule Home uses for "N agents in M chats".
  const workingKeys = useMemo(() => new Set(workingChats(rows, dashboardActivity(p.state, lives, p.now).chats, p.now).map((c) => c.key)), [rows, p.state, lives, p.now]);
  // A chat stays in the working tray until its turn ends (its own status), not only while recent activity counts it.
  const traySeen = useRef(new Map<string, number>()).current;
  const heldKeys = holdWorking(rows, new Set(rows.filter((r) => workingKeys.has(r.key) || statusWorking(r, p.now)).map((r) => r.key)), traySeen, p.now);
  const working = rows.filter((r) => heldKeys.has(r.key));
  const sessionsByKey = useMemo(() => new Map(Object.values(p.state.sessions).map((s) => [s.key, s])), [p.state]);
  const waiting = rows.filter((r) => r.status === 'waiting');
  // One project per machine, kept in projects.json on the server. Without that API, each machine still gets a plain entry.
  const machineProjects: Project[] = ready ? hostNames().flatMap((h) => {
    const sps = serverProjects.available ? serverProjects.projects.filter((x) => x.host === h)
      : [{ id: h, host: h, name: hostLabel(h), folder: null, color: null, logo: null, logoRev: 0, pinned: false, archived: false, isLocal: h === localHost() }];
    return sps.filter((sp) => !sp.archived).map((sp) => ({ id: sp.id, name: sp.name, host: h, sp }));
  }).sort((a, b) => Number(!!b.sp?.pinned) - Number(!!a.sp?.pinned)) : [];
  const archivedProjects = ready ? serverProjects.projects.filter((x) => x.archived) : [];
  const customProjects = ready ? projects.filter((x) => !x.host) : [];
  const project = [...machineProjects, ...customProjects].find((x) => x.id === filter);
  // The filter button picks archived or not and which stages show; Inbox and the Archived page keep their own meaning.
  const base = chatFilter.show === 'archived' ? archived : chatFilter.show === 'both' ? [...rows, ...archived] : rows;
  const picked = filter === 'archived' ? archived : filter === 'inbox' ? waiting : project ? base.filter((r) => inProject(r, project)) : markFilter(filter, base, marks) ?? base;
  const scoped = chatFilter.stages.length && filter !== 'inbox' ? picked.filter((r) => chatFilter.stages.includes(r.status)) : picked;
  const matched = useMemo(() => {
    const q = query.trim().toLowerCase();
    const hit = filterByQuery(scoped, q, (r) => `${r.title} ${r.host} ${r.project} ${r.branch ?? ''} ${(marks[r.key]?.tags ?? []).map((t) => `#${t}`).join(' ')}`);
    // Pinned chats lead the list; the sort is stable, so start order holds inside each group.
    // The list shows the most recent chat first; the Working card keeps the rows' own order (least recent first).
    return [...hit].reverse().sort((a, b) => Number(!!marks[b.key]?.pinned) - Number(!!marks[a.key]?.pinned));
  }, [scoped, query, marks]);
  const ageActive = !query.trim() && filter !== 'inbox' && filter !== 'archived';
  const aged = ageActive ? filterByAge(matched, age, p.now, (r) => !!marks[r.key]?.pinned || r.key === p.activeKey) : { shown: matched, hidden: 0 };
  const shown = aged.shown;
  const bulk = useChatSelection(useMemo(() => shown.map((r) => r.key), [shown]));
  const heading = filter === 'archived' ? 'Archived' : filter === 'inbox' ? 'Inbox' : filter === STARRED_FILTER ? 'Starred' : filter.startsWith(TAG_FILTER) ? `#${filter.slice(TAG_FILTER.length)}` : project?.name ?? 'All chats';

  const machinesLegend = `Host dots on chat tiles: ${hostNames().map(hostLabel).join(', ')}.`;

  // Opacity only: a layout (FLIP) or y transform leaves reordered rows drawn over each other mid-move.
  const rowFade = reduce ? { duration: 0 } : leafFade;
  const rowVariants = { hidden: { opacity: 0 }, shown: { opacity: 1, transition: rowFade }, exit: { opacity: 0, transition: rowFade } };
  const navCompact = !!p.navRail;
  const toolConnectors = (useConnectors().list ?? []).filter((c) => c.group !== 'Models' && c.status.signedIn);
  const boardOpen = useBoardRoute().open; // board lane
  const healthOpen = useHealthRoute() && !boardOpen;
  // One menu item lights at a time: an open page (Settings, Board, Health) wins over the list filter, which wins over Home.
  const boardOn = boardOpen && !p.settingsOpen;
  const healthOn = healthOpen && !p.settingsOpen;
  const navFilter = boardOpen || healthOpen || p.settingsOpen ? '' : filter;
  const homeOn = p.home && navFilter !== '' && !['inbox', 'archived', STARRED_FILTER].includes(navFilter);

  const closeMenu = (refocus = true) => {
    const key = menuKey;
    setMenuKey(null);
    setHandoffErr(null);
    setHandoffConfirm(null);
    if (refocus && key) requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-more="${CSS.escape(key)}"]`)?.focus());
  };
  const handoffBody = (r: Row, to: string, skipGit?: boolean) => {
    const extra = skipGit ? { skipGit: true as const } : {};
    if (r.live?.id) return { to, id: r.live.id, ...extra };
    const sid = sessionsByKey.get(r.key)?.session_id ?? r.live?.claudeSessionId;
    if (!sid || !r.cwd) throw new Error('This chat cannot be moved yet.');
    return { to, source: { host: r.host, session_id: sid, cwd: r.cwd, title: r.title }, ...extra };
  };
  const runHandoff = (r: Row, to: string, skipGit?: boolean) => {
    setHandoffBusy(true);
    setHandoffErr(null);
    void sessionHandoff(handoffBody(r, to, skipGit))
      .then((info) => {
        setHandoffConfirm(null);
        closeMenu(false);
        void refresh();
        p.onOpen(liveKey(info.id));
      })
      .catch((e: unknown) => {
        if (e instanceof HandoffError && e.code === 'no-remote' && !skipGit) {
          setHandoffConfirm({ key: r.key, to, folder: baseName(r.cwd) || r.cwd });
          return;
        }
        setHandoffErr(e instanceof Error ? e.message : 'Handoff failed');
      })
      .finally(() => setHandoffBusy(false));
  };
  const refocusTile = (key: string) => focusKey(key);
  // Focus a chat row by key. A windowed row is mounted first (it is the roving key, so it is forced into the window).
  const focusKey = (key: string) => {
    pendingFocus.current = key;
    setRovingKey(key);
    requestAnimationFrame(() => runPendingFocus());
  };
  const runPendingFocus = () => {
    const key = pendingFocus.current;
    if (!key) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-chat="${CSS.escape(key)}"]`);
    if (el) { pendingFocus.current = null; el.focus(); }
  };
  const cancelDelete = (key: string) => {
    setDeleteKey(null);
    refocusTile(key);
  };
  const confirmDelete = (r: Row) => {
    setDeleteKey(null);
    deleteChatForever(r.key).then(() => {
      // Move focus to the neighbouring chat before this tile disappears.
      const order = navKeysRef.current;
      const i = order.indexOf(r.key);
      const next = order[i + 1] ?? order[i - 1];
      if (next) focusKey(next); else listRef.current?.querySelector<HTMLElement>('input[type=search]')?.focus();
      setDeletedKeys((m) => ({ ...m, [r.key]: true }));
      window.dispatchEvent(new CustomEvent('canopy:deleted', { detail: r.key }));
      refresh();
    }, (e) => {
      notify(`Could not delete: ${e instanceof Error ? e.message : String(e)}`);
      refocusTile(r.key);
    });
  };
  const finishRename = (r: Row, save: boolean) => {
    setRenaming(null);
    const t = draft.trim();
    if (!save || !t || t === r.title) return;
    // A live chat keeps its title on the server; drop any older local title so the two never disagree.
    if (r.live) renameSession(r.live.id, t).then(() => setMark(r.key, { title: undefined }), (e) => console.error(e)).finally(refresh);
    else setMark(r.key, { title: t });
  };
  const finishProject = (save: boolean) => {
    const name = draft.trim();
    if (save && name) {
      if (adding) {
        const id = `p-${Date.now()}`;
        setProjects((ps) => [...ps, { id, name, match: name }]);
        setFilter(id);
      } else if (renamingProject) {
        setProjects((ps) => ps.some((x) => x.id === renamingProject) ? ps.map((x) => (x.id === renamingProject ? { ...x, name } : x)) : [...ps, { id: renamingProject, name, host: renamingProject }]);
      }
    }
    setAdding(false);
    setRenamingProject(null);
  };

  const projectInput = (
    <input
      autoFocus
      aria-label="Project name"
      placeholder="Folder or repo name"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => finishProject(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finishProject(true);
        else if (e.key === 'Escape') finishProject(false);
      }}
      className="h-7 min-w-0 flex-1 rounded-[4px] border border-border bg-transparent px-2 text-[13px] text-text placeholder:text-text-3"
    />
  );

  const grouped = !query.trim() && filter !== 'inbox' && filter !== 'archived';
  const loose = grouped ? shown.filter((r) => marks[r.key]?.pinned || !folders.some((f) => f.id === folderOf[r.key])) : shown;
  const pinnedRows = grouped ? loose.filter((r) => marks[r.key]?.pinned) : [];
  const looseRows = grouped ? loose.filter((r) => !marks[r.key]?.pinned) : loose;
  const insideOf = (f: ChatFolder) => shown.filter((r) => folderOf[r.key] === f.id && !marks[r.key]?.pinned);
  // Every chat row in the order it is drawn: pinned, open folders, then the rest.
  const navKeys = [
    ...pinnedRows.map((r) => r.key),
    ...(grouped ? folders.filter((f) => f.open).flatMap((f) => insideOf(f).map((r) => r.key)) : []),
    ...looseRows.map((r) => r.key),
  ];
  navKeysRef.current = navKeys;
  const tabKey = rovingKey && navKeys.includes(rovingKey) ? rovingKey : p.activeKey && navKeys.includes(p.activeKey) ? p.activeKey : navKeys[0];
  const windowed = looseRows.length >= WINDOW_MIN;
  const looseKeys = looseRows.map((r) => r.key);
  const forced = new Set([tabKey, rovingKey, menuKey, renaming, deleteKey, tagging].filter((k): k is string => !!k));
  const span = windowed ? windowRows({ keys: looseKeys, heights, top: view.top, height: view.height, forced }) : null;
  const moveChat = (key: string, id: string | null) => {
    if (!key) return;
    setFolderOf((m) => {
      const next = { ...m };
      if (id) next[key] = id; else delete next[key];
      return next;
    });
  };
  const finishFolder = (save: boolean) => {
    const name = draft.trim();
    if (save && name) {
      if (folderEdit === 'new') setFolders((fs) => [...fs, { id: `f-${Date.now()}`, name, open: true }]);
      else setFolders((fs) => fs.map((x) => (x.id === folderEdit ? { ...x, name } : x)));
    }
    setFolderEdit(null);
  };
  const folderInput = (f?: ChatFolder) => (
    <input
      autoFocus
      aria-label={f ? 'Folder name' : 'New folder name'}
      placeholder="Folder name"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => finishFolder(true)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finishFolder(true);
        else if (e.key === 'Escape') finishFolder(false);
      }}
      className="h-7 min-w-0 flex-1 rounded-[4px] border border-border bg-transparent px-2 text-[13px] text-text placeholder:text-text-3"
    />
  );

  // The Working card sits in the nav, just above Settings. With the nav on the icon rail or hidden it moves to the foot of the chat list.
  const workingInList = navCompact || p.navOpen === false;
  const workingCard = (
    <div role="group" aria-label="Chats working" className={`aw-working-tray relative${workingInList ? '' : ' aw-attention p-1.5'}`}>
                  <div className="flex items-center gap-2 px-2 py-1 pr-9 text-[12px] text-text-2">
                    <span>Working</span>
                    <span role="img" aria-label={`${working.length} chat${working.length === 1 ? '' : 's'} working`} className="absolute right-1.5 top-1.5 grid h-[14px] min-w-[14px] place-items-center rounded-full bg-[var(--accent-fill)] px-[3px] text-[9px] font-semibold leading-none tabular-nums text-[var(--on-accent)]">{working.length}</span>
                  </div>
                  {working.map((r) => {
                    const step = trayStep(r.tool, sessionsByKey.get(r.key));
                    return (
                    <button
                      key={r.key}
                      type="button"
                      title={step ? `${r.title}
    ${step}` : r.title}
                      aria-current={r.key === p.activeKey && !p.home ? 'true' : undefined}
                      onClick={() => p.onOpen(r.key)}
                      className={`flex w-full flex-col gap-0.5 rounded-[var(--radius-s)] px-2 py-1.5 text-left hover:bg-hover ${r.key === p.activeKey && !p.home ? 'bg-hover' : ''}`}
                    >
                      {/* Both lines end at a word or path boundary (wordCut); the two-line clamp only catches text wider than the tray. */}
                      {/* The step and model lines start where the title text starts (duck column w-3 + gap-3.5 = 1.625rem). */}
                      <span className="flex items-start gap-3.5"><span className="flex h-4 w-3 shrink-0 items-center justify-center"><WorkingDuck cwd={r.cwd} host={r.host} /></span><span className="line-clamp-2 min-w-0 break-words text-[13px] font-semibold leading-[1.15rem] text-text"><Shimmer text={r.title}>{breakable(wordCut(r.title, 44))}</Shimmer></span></span>
                      <span className="mt-1.5 flex items-center gap-1 pl-[1.625rem] text-[11px] leading-4 text-text-3">
                        <span className="flex h-4 w-3 shrink-0 items-center justify-center"><CanopyMark size={12} blooming className="cm-steady" /></span>
                        <span className="min-w-0 flex-1 truncate">{step || 'Thinking'}</span>
                      </span>
                      <span className="mt-1 flex items-center gap-1 pl-[1.625rem] text-[11px] leading-4 text-text-3">
                        <span className="flex h-4 w-3 shrink-0 items-center justify-center"><ModelLogo model={r.model} /></span>
                        <span className="min-w-0 truncate">{modelLabel(r.model)}</span>
                        <span className="ml-auto shrink-0 whitespace-nowrap tabular-nums">{fmtElapsed(p.now - r.since)}</span>
                      </span>
                    </button>
                    );
                  })}
    </div>
  );

  const tile = (r: Row, inWindow = false) => {
    const active = r.key === p.activeKey && !p.home;
    const isWorkingRow = heldKeys.has(r.key);
    // Another app runs this chat (no Canopy session): its text stays at AA contrast, one step brighter than a Canopy chat's meta lines.
    const ro = !r.live;
    const meta = ro ? 'text-text-2' : 'text-text-3';
    const unread = !active && isUnread(seen, r.key, r.last, r.status);
    const showHost = filter === 'all';
    const pathLabel = r.branch ? `${r.project}/${r.branch}` : r.project;
    return (
      <motion.div key={r.key} data-row={r.key} variants={rowVariants} initial={inWindow ? false : 'hidden'} animate="shown" exit="exit" className="group relative mb-1"
          onFocus={() => setRovingKey(r.key)}
          onContextMenu={(e) => {
          e.preventDefault();
          setMenuKey(r.key);
        }}
      >
        {renaming === r.key ? (
          <div className="rounded-[var(--radius-m)] bg-[var(--raised)] p-3">
            <input
              autoFocus
              aria-label="Chat title"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              onBlur={() => finishRename(r, true)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') finishRename(r, true);
                else if (e.key === 'Escape') finishRename(r, false);
              }}
              className="h-7 w-full rounded-[4px] border border-border bg-transparent px-2 text-[14px] text-text"
            />
          </div>
        ) : (
          <button
            type="button"
            data-nav
            data-chat={r.key}
            tabIndex={r.key === tabKey ? 0 : -1}
            data-selected={bulk.has(r.key) || undefined}
            draggable
            onDragStart={(e) => { e.dataTransfer.setData('text/canopy-chat', r.key); e.dataTransfer.effectAllowed = 'move'; }}
            aria-current={active ? 'true' : undefined}
            title={r.title}
            onClick={(e) => { if (!bulk.click(e, r.key, tileOrder())) p.onOpen(r.key); }}
            onKeyDown={(e) => {
              const order = navKeysRef.current;
              const at = order.indexOf(r.key);
              if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey) || e.key === 'ArrowRight') {
                e.preventDefault();
                setMenuKey(r.key);
                return;
              }
              if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) && at >= 0) {
                e.preventDefault();
                const to = e.key === 'Home' ? 0 : e.key === 'End' ? order.length - 1 : Math.min(order.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)));
                if (order[to] !== r.key) focusKey(order[to]);
                return;
              }
              // x selects the focused chat, Shift+x extends the range, as in most mail apps.
              if (e.key.toLowerCase() !== 'x' || e.ctrlKey || e.metaKey || e.altKey) return;
              e.preventDefault();
              bulk.click({ shiftKey: e.shiftKey, ctrlKey: !e.shiftKey, metaKey: false }, r.key, tileOrder());
            }}
            className={`flex w-full flex-col gap-1 rounded-[var(--radius-m)] px-3 py-2.5 text-left transition-colors hover:bg-hover ${active ? 'bg-[var(--raised)] shadow-[var(--shadow-1)]' : ''}`}
          >
            <span className={`flex items-center gap-1.5 text-[12px] ${meta}`}>
              {isWorkingRow ? <span data-row-mark="working" className="flex size-3 shrink-0 items-center justify-center"><ModelLogo model={r.model} /></span> : <ModelLogo model={r.model} />}
              <span className="truncate">{modelLabel(r.model)}</span>
              <span className="ml-auto flex shrink-0 items-center gap-1 group-hover:invisible group-focus-within:invisible">
                {isWorkingRow ? null : r.status === 'waiting' ? (
                  <span className="flex items-center gap-1 text-[12px]" style={{ color: 'var(--waiting)' }}>
                    <Hand size={12} aria-hidden />
                    Waiting
                  </span>
                ) : r.status === 'stale' ? (
                  <span className="flex items-center gap-1.5 text-[12px] text-text-3">
                    <span className="aw-nav-machine-dot" style={{ background: statusColor(r.status) }} aria-hidden />
                    Stale
                  </span>
                ) : null}
              </span>
            </span>
            <span className={`line-clamp-2 break-words text-[14px] leading-snug ${unread ? 'font-semibold' : 'font-medium'} ${active || isWorkingRow || unread || ro ? 'text-text' : 'text-text-2'}`}>
              {bulk.has(r.key) && <span className="sr-only">Selected: </span>}
              {unread && <span className="aw-unread-dot" role="img" aria-label="New reply" />}{isWorkingRow ? <Shimmer>{r.title}</Shimmer> : r.title}
            </span>
            {isWorkingRow && (
              <span className="flex items-center gap-1 text-[12px]" style={{ color: 'var(--accent-text)' }}>
                <Shimmer>Working</Shimmer>
                <CanopyMark size={12} blooming className="cm-steady" />
              </span>
            )}
            <MarkBadges chatKey={r.key} />
            <span className={`flex min-w-0 items-center gap-1.5 text-[12px] ${meta}`}>
              <GitBranch size={12} aria-hidden className="shrink-0" />
              {/* The branch wraps out of the one visible line when it does not fit, so no name is cut mid-word. */}
              <span className="flex h-[1lh] min-w-0 flex-wrap items-center overflow-hidden" title={showHost ? `${pathLabel} on ${hostLabel(r.host)}` : pathLabel}>
                <span className="min-w-0 max-w-full truncate">{r.project}</span>
                {r.branch && <span className="shrink-0 whitespace-nowrap">/{r.branch}</span>}
              </span>
              <span className="ml-auto shrink-0 tabular-nums">{ago(r.last, p.now)}</span>
            </span>
          </button>
        )}
        {renaming !== r.key && (
          <div className="aw-chat-actions absolute right-2 top-2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
            <IconButton
              icon={MoreHorizontal}
              label="Chat actions"
              data-more={r.key}
              tabIndex={-1}
              aria-haspopup="menu"
              aria-expanded={menuKey === r.key}
              onClick={() => setMenuKey(menuKey === r.key ? null : r.key)}
            />
          </div>
        )}
        {menuKey === r.key && (
          <Menu
            live={r.live}
            folders={folders}
            folderId={folderOf[r.key]}
            onMove={(id) => moveChat(r.key, id)}
            archived={!!r.archived}
            onArchive={(on) => setArchived(r, on)}
            onRequestDelete={() => setDeleteKey(r.key)}
            chatKey={r.key}
            onTags={() => setTagging(r.key)}
            onClose={closeMenu}
            onRename={() => {
              setDraft(r.title);
              setRenaming(r.key);
            }}
            handoffTargets={engineOf(r.model) === 'claude' ? hostNames().filter((h) => h !== r.host) : []}
            handoffErr={handoffErr}
            handoffBusy={handoffBusy}
            onHandoff={(to) => runHandoff(r, to)}
          />
        )}
        {handoffConfirm?.key === r.key && (
          <HandoffConfirm
            folder={handoffConfirm.folder}
            busy={handoffBusy}
            onCancel={() => setHandoffConfirm(null)}
            onMove={() => {
              const row = rows.find((x) => x.key === handoffConfirm.key);
              if (row) runHandoff(row, handoffConfirm.to, true);
            }}
          />
        )}
        {tagging === r.key && <TagEditor chatKey={r.key} onClose={(refocus = true) => { setTagging(null); if (refocus) refocusTile(r.key); }} />}
        <AnimatePresence>
          {deleteKey === r.key && (
            <DeleteConfirm title={r.title} onCancel={() => cancelDelete(r.key)} onConfirm={() => confirmDelete(r)} />
          )}
        </AnimatePresence>
      </motion.div>
    );
  };

  // Windowing: follow the scroll box, then measure the mounted rows so spacers match real heights.
  const syncView = () => {
    const sc = scrollRef.current;
    if (!sc) return;
    const loose = looseRef.current;
    const top = loose ? Math.max(0, sc.getBoundingClientRect().top - loose.getBoundingClientRect().top) : 0;
    setView((v) => (Math.abs(v.top - top) < 24 && v.height === sc.clientHeight ? v : { top, height: sc.clientHeight }));
  };
  useEffect(() => {
    const sc = scrollRef.current;
    if (!sc || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncView);
    ro.observe(sc);
    syncView();
    return () => ro.disconnect();
  }, [windowed]);
  useLayoutEffect(() => {
    if (!windowed) return;
    let changed = false;
    for (const el of looseRef.current?.querySelectorAll<HTMLElement>('[data-row]') ?? []) {
      const stride = el.getBoundingClientRect().height + 6;
      const key = el.dataset.row!;
      if (Math.abs((heights.get(key) ?? 0) - stride) > 0.5) { heights.set(key, stride); changed = true; }
    }
    if (changed) setMeasured((n) => n + 1);
    syncView();
  });
  useLayoutEffect(() => { runPendingFocus(); });

  return (
    <>
      <nav ref={navRef} aria-label="Canopy" inert={p.navOpen === false} onKeyDown={arrowNav(navRef)} className={`aw-nav flex h-full min-h-0 flex-col border-r border-border bg-[var(--bg)]${navCompact ? ' is-compact' : ''}`}>
        <div className="aw-nav-head">
          {!navCompact && (
            <button type="button" aria-current={homeOn ? 'page' : undefined} aria-label="Canopy home" title="Home" onClick={p.onHome} className="aw-nav-home">
              <CanopyWordmark blooming={working.length > 0} />
            </button>
          )}
          {navCompact && p.navCollapsed ? <IconButton icon={PanelLeftOpen} label="Expand menu" onClick={p.onExpandNav} /> : <>
          {navCompact && p.onPinNav && (
            <IconButton
              icon={Pin}
              label={p.navPinned ? 'Unpin menu open' : 'Pin menu open'}
              active={!!p.navPinned}
              onClick={p.onPinNav}
            />
          )}
          <span className="flex items-center gap-0.5">
            {p.onCollapseNav && <IconButton icon={PanelLeftClose} label={navCompact ? 'Hide menu' : 'Collapse menu'} onClick={p.onCollapseNav} />}
          </span>
          </>}
        </div>
        <div className={`flex flex-col gap-0.5 ${navCompact ? 'px-1' : 'px-3'}`}>
          <button type="button" data-nav onClick={p.onSearch} title="Search" className={`${navCls} text-text-2${navCompact ? ' aw-nav-icon' : ''}`}>
            <Search size={16} />
            {!navCompact && <>Search{p.searchKeys && <span className="ml-auto text-[12px] text-text-3">{p.searchKeys}</span>}</>}
          </button>
          {navCompact && (
            <button type="button" data-nav aria-current={homeOn ? 'page' : undefined} aria-label="Canopy home" title="Home" onClick={p.onHome} className={`${navCls} ${homeOn ? 'bg-[var(--raised)] text-text' : 'text-text-2'} aw-nav-icon`}>
              <CanopyMark size={18} />
            </button>
          )}
          {/* board lane */}
          <button type="button" data-nav aria-current={boardOn ? 'page' : undefined} title="Board" onClick={() => openBoard()} className={`${navCls} ${boardOn ? 'bg-[var(--raised)] text-text' : 'text-text-2'}${navCompact ? ' aw-nav-icon' : ''}`}>
            <KanbanSquare size={16} />
            {!navCompact && 'Board'}
          </button>
          <button type="button" data-nav aria-current={healthOn ? 'page' : undefined} title="Health" onClick={openHealth} className={`${navCls} ${healthOn ? 'bg-[var(--raised)] text-text' : 'text-text-2'}${navCompact ? ' aw-nav-icon' : ''}`}>
            <Activity size={16} />
            {!navCompact && 'Health'}
          </button>
          <button type="button" data-nav aria-pressed={navFilter === 'inbox'} title="Inbox" onClick={() => setFilter('inbox')} className={`${navCls} ${navFilter === 'inbox' ? 'bg-[var(--raised)] text-text' : 'text-text-2'}${navCompact ? ' aw-nav-icon' : ''}`}>
            <Inbox size={16} />
            {!navCompact && <>Inbox<Count n={waiting.length} tone="var(--waiting)" /></>}
          </button>
          <button type="button" data-nav aria-pressed={navFilter === 'archived'} title="Archived" onClick={() => setFilter('archived')} className={`${navCls} ${navFilter === 'archived' ? 'bg-[var(--raised)] text-text' : 'text-text-2'}${navCompact ? ' aw-nav-icon' : ''}`}>
            <Archive size={16} />
            {!navCompact && <>Archived<Count n={archived.length} /></>}
          </button>
          {toolConnectors.map((c) => (
            <button key={c.id} type="button" data-nav title={c.name} aria-label={c.name} data-testid={`rail-${c.id}`} onClick={() => window.dispatchEvent(new CustomEvent('canopy:open-settings', { detail: 'connections' }))} className={`${navCls} text-text-2${navCompact ? ' aw-nav-icon' : ''}`}>
              <ConnectorIcon id={c.id} icon={c.icon} size={16} />
              {!navCompact && c.name}
            </button>
          ))}
          <MarksNav filter={navFilter} setFilter={setFilter} compact={navCompact} navCls={navCls} starredCount={rows.filter((r) => marks[r.key]?.starred).length} />
        </div>

        {ready && (
          <>
            <div className={`aw-nav-section relative mt-4 flex items-center justify-between pb-1 ${navCompact ? 'px-2' : 'px-5'}`}>
              <span className="text-[12px] text-text-3" title={machinesLegend}>Projects</span>
              {!navCompact && serverProjects.available && <IconButton icon={Plus} label="New project" aria-expanded={newProject} aria-haspopup="dialog" onClick={() => setNewProject((o) => !o)} />}
              {newProject && <NewProject onClose={() => setNewProject(false)} onCreated={(sp) => setFilter(sp.id)} />}
            </div>
            <div className={`min-h-0 flex-1 overflow-y-auto ${navCompact ? 'px-1' : 'px-3'}`}>
              {machineProjects.map((x) => {
                const mine = rows.filter((r) => inProject(r, x));
                const busy = mine.filter((r) => workingKeys.has(r.key)).length;
                const reach = machineReachLabel(x.host!, enginesData, rows);
                return (
                  <ProjectRow
                    key={x.id}
                    project={x.sp!}
                    selected={filter === x.id}
                    compact={navCompact}
                    online={reach !== 'Offline' && reach !== 'No data'}
                    editor={serverProjects.editor}
                    fallbackColor={hostColor(x.host!)}
                    count={mine.length}
                    busy={busy}
                    className={navCls}
                    onSelect={() => setFilter(x.id)}
                  />
                );
              })}
              <ArchivedProjects projects={archivedProjects} compact={navCompact} />
            </div>
          </>
        )}

        {customProjects.length > 0 && (
          <>
            <div className={`aw-nav-section mt-4 flex items-center justify-between pb-1 ${navCompact ? 'px-2' : 'px-5'}`}>
              <span className="text-[12px] text-text-3">Other projects</span>
              {!navCompact && <IconButton icon={Plus} label="Add project" onClick={() => { setDraft(''); setAdding(true); }} />}
            </div>
            <div className={`min-h-0 overflow-y-auto ${navCompact ? 'px-1' : 'px-3'}`}>
              {customProjects.map((x) => {
                const mine = rows.filter((r) => inProject(r, x));
                const busy = mine.filter((r) => workingKeys.has(r.key)).length;
                const sel = filter === x.id;
                return (
                  <div key={x.id} className="group relative" onContextMenu={(e) => { e.preventDefault(); setProjectMenu(x.id); }}>
                    {renamingProject === x.id ? (
                      <div className={navCls}>{projectInput}</div>
                    ) : (
                      <button type="button" data-nav aria-pressed={sel} title={x.name} onClick={() => setFilter(x.id)} className={`${navCls} ${sel ? 'bg-[var(--raised)] text-text' : 'text-text-2'}${navCompact ? ' aw-nav-icon' : ''}`}>
                        <CanopyMark size={16} blooming={busy > 0} />
                        {!navCompact && (
                          <>
                            <span className="min-w-0 flex-1 truncate">{busy > 0 ? <Shimmer text={x.name}>{x.name}</Shimmer> : x.name}</span>
                            {!busy && <Count n={mine.length} />}
                          </>
                        )}
                      </button>
                    )}
                    {projectMenu === x.id && (
                      <ProjectMenu
                        project={x}
                        onClose={() => setProjectMenu(null)}
                        onRename={() => { setDraft(x.name); setRenamingProject(x.id); }}
                        onRemove={() => { setProjects((ps) => ps.filter((y) => y.id !== x.id)); if (sel) setFilter('all'); }}
                      />
                    )}
                  </div>
                );
              })}
              {adding && !navCompact && <div className={navCls}>{projectInput}</div>}
            </div>
          </>
        )}

        {!workingInList && working.length > 0 && <div className="aw-working-nav shrink-0 px-2 pb-2">{workingCard}</div>}
        {/* mt-auto pins the footer to the bottom before the machine list (the flex-1 block) is drawn. */}
        <div className={`mt-auto flex items-center justify-between border-t border-border py-2 ${navCompact ? 'flex-col gap-1 px-1' : 'gap-2 px-3'}`}>
          <button type="button" title="Settings" onClick={p.onSettings} className={`flex h-8 items-center gap-2 rounded-[var(--radius-s)] px-2 text-[13px] text-text-2 hover:bg-hover hover:text-text${navCompact ? ' w-full justify-center' : ''}`}>
            <Settings size={16} />
            {!navCompact && 'Settings'}
          </button>
          {!navCompact && p.footer}
        </div>
      </nav>

      <section
        ref={listRef}
        aria-label="Chats"
        inert={p.listDrawer ? !p.listDrawerOpen : p.listOpen === false}
        onKeyDown={arrowNav(listRef)}
        className={`aw-list flex h-full min-h-0 flex-col border-r border-border bg-[var(--bg)]${p.listDrawer ? ' aw-list-drawer' : ''}${p.listDrawerOpen ? ' is-open' : ''}`}
      >
        <div className="aw-list-head">
          <h2 className="truncate text-[15px] font-semibold text-text">{heading}</h2>
          <span className="aw-list-head-actions">
            {shown.some((r) => r.key !== p.activeKey && isUnread(seen, r.key, r.last, r.status)) && <IconButton icon={CheckCheck} label="Mark all as read" onClick={() => markAllSeen(Object.fromEntries(shown.map((r) => [r.key, r.last])))} />}
            <IconButton icon={FolderPlus} label="New folder" onClick={() => { setDraft(''); setFolderEdit('new'); }} />
            {filter !== 'all' && <IconButton icon={MessagesSquare} label="All chats" onClick={() => setFilter('all')} />}
            <IconButton icon={Plus} label="New chat" onClick={p.onNewChat} />
            {p.onCollapseList && !p.listDrawer && <IconButton icon={PanelLeftClose} label="Hide chat list" onClick={p.onCollapseList} />}
            {p.onCollapseList && p.listDrawer && p.listDrawerOpen && <IconButton icon={PanelLeftClose} label="Hide chat list" onClick={p.onCollapseList} />}
          </span>
        </div>
        <div className="flex items-center gap-1 px-3 pb-2">
          <label className="aw-list-search flex h-8 min-w-0 flex-1 items-center gap-2 rounded-[var(--radius-s)] border border-border bg-[var(--raised)] px-2 text-text-3 transition-[border-color] focus-within:border-border-strong">
            <Search size={14} aria-hidden />
            <input
              type="search"
              aria-label="Search conversations"
              placeholder="Search conversations"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  // Clearing the search is all this Escape does; a chat selection stays.
                  e.preventDefault();
                  e.stopPropagation();
                  setQuery('');
                }
              }}
              className="min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none placeholder:text-text-3"
            />
          </label>
          <ChatFilterMenu value={chatFilter} onChange={setChatFilter} age={age} onAge={setAge} />
        </div>
        <div
          ref={scrollRef}
          onScroll={syncView}
          className="min-h-0 flex-1 overflow-y-auto px-2 pb-3"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); setDropTarget(null); moveChat(e.dataTransfer.getData('text/canopy-chat'), null); }}
        >
          {ready && shown.length === 0 && (
            <p className="px-3 py-6 text-[13px] text-text-3">{filter === 'archived' ? 'No archived chats.' : filter === 'inbox' ? 'Nothing is waiting on you.' : filter === STARRED_FILTER && !query ? 'No starred chats. Star one from its menu.' : query ? 'No chats match.' : 'No chats here yet.'}</p>
          )}
          {pinnedRows.map((r) => tile(r))}
          {grouped && folders.map((f) => {
            const inside = insideOf(f);
            const busy = inside.some((r) => r.status === 'working');
            return (
              <div
                key={f.id}
                className={`mb-1 rounded-[var(--radius-m)] ${dropTarget === f.id ? 'bg-hover shadow-[inset_0_0_0_1px_var(--accent-text)]' : ''}`}
                onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setDropTarget(f.id); }}
                onDragLeave={() => setDropTarget((t) => (t === f.id ? null : t))}
                onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setDropTarget(null); moveChat(e.dataTransfer.getData('text/canopy-chat'), f.id); }}
              >
                <div className="group relative" onContextMenu={(e) => { e.preventDefault(); setFolderMenu(f.id); }}>
                  {folderEdit === f.id ? (
                    <div className={navCls}>{folderInput(f)}</div>
                  ) : (
                    <button type="button" data-nav aria-expanded={f.open} onClick={() => setFolders((fs) => fs.map((x) => (x.id === f.id ? { ...x, open: !x.open } : x)))} className={`${navCls} text-text-2`}>
                      <motion.span animate={{ rotate: f.open ? 90 : 0 }} transition={reduce ? { duration: 0 } : leafSpring} className="flex"><ChevronRight size={14} aria-hidden /></motion.span>
                      {busy ? <CanopyMark size={16} blooming /> : <Folder size={16} aria-hidden />}
                      <span className="min-w-0 flex-1 truncate text-text">{busy ? <Shimmer>{f.name}</Shimmer> : f.name}</span>
                      <Count n={inside.length} />
                    </button>
                  )}
                  {folderMenu === f.id && (
                    <ProjectMenu
                      project={{ id: f.id, name: f.name }}
                      onClose={() => setFolderMenu(null)}
                      onRename={() => { setDraft(f.name); setFolderEdit(f.id); }}
                      onRemove={() => {
                        setFolders((fs) => fs.filter((x) => x.id !== f.id));
                        setFolderOf((m) => Object.fromEntries(Object.entries(m).filter(([, v]) => v !== f.id)));
                      }}
                    />
                  )}
                </div>
                <AnimatePresence initial={false}>
                  {f.open && (
                    <motion.div
                      initial={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
                      animate={reduce ? { opacity: 1 } : { opacity: 1, height: 'auto' }}
                      exit={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
                      transition={leafFade}
                      className="ml-3 flex flex-col gap-1 overflow-hidden border-l border-border pl-1"
                    >
                      {inside.length ? inside.map((r) => tile(r)) : <p className="px-3 py-2 text-[12px] text-text-3">Drag a chat here</p>}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
          {folderEdit === 'new' && <div className={navCls}>{folderInput()}</div>}
          {span ? (
            <div ref={looseRef} className="flex flex-col gap-0.5">
              {span.indices.map((k, n) => {
                const gap = span.offsets[k] - span.offsets[n ? span.indices[n - 1] + 1 : 0];
                return (
                  <Fragment key={looseKeys[k]}>
                    {gap > 0 && <div aria-hidden style={{ height: gap }} />}
                    {tile(looseRows[k], true)}
                  </Fragment>
                );
              })}
              {span.offsets[looseKeys.length] - span.offsets[span.indices[span.indices.length - 1] + 1] > 0 && <div aria-hidden style={{ height: span.offsets[looseKeys.length] - span.offsets[span.indices[span.indices.length - 1] + 1] }} />}
            </div>
          ) : (
            <motion.div variants={leafStagger} initial="hidden" animate="shown" className="flex flex-col gap-0.5">
              <AnimatePresence initial={false}>
                {looseRows.map((r) => tile(r))}
              </AnimatePresence>
            </motion.div>
          )}
          {aged.hidden > 0 && (
            <button type="button" onClick={() => setAge('all')} className="px-3 py-2 text-left text-[12px] text-text-3 underline-offset-2 hover:text-text-2 hover:underline">
              {aged.hidden} older chat{aged.hidden === 1 ? '' : 's'} hidden
            </button>
          )}
        </div>
        <BulkBar keys={bulk.selected} lastOf={(k) => all.find((r) => r.key === k)?.last ?? Date.now()} onClear={bulk.clear}
          onArchive={(keys) => {
            const hit = all.filter((r) => keys.includes(r.key));
            for (const r of hit) setArchived(r, true, true);
            notify(hit.length === 1 ? 'Chat archived' : `${hit.length} chats archived`, () => { for (const r of hit) setArchived(r, false, true); });
          }} />
        {toast && <Toast toast={toast} onClose={() => setToast((t) => (t?.id === toast.id ? null : t))} />}
        <AttentionBubble chats={rows.filter((r) => r.status === 'waiting')} onOpen={p.onOpen} now={p.now} hasWork={workingInList && working.length > 0}>
{workingInList && workingCard}
        </AttentionBubble>
      </section>
    </>
  );
}
