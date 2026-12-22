import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { CheckCheck, Cloud, ChevronRight, Folder, Inbox, KanbanSquare, LayoutDashboard, LayoutGrid, LogOut, MessageSquare, MessagesSquare, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Pin, Plus, RefreshCw, Search, Server, Settings, ShieldCheck, Trees, Users, Wind, type LucideIcon } from 'lucide-react';
import { TEAM, openAudit, signOut, useTeamMe } from './team';
import { Button, IconButton } from './ui';
import { useAutomations } from './automations/api';
import type { Automation } from './automations/model';
import { inFolder } from './projects/folder';
import { publishProjectPage } from './projects/pageData';
import { openProjectPage, useProjectRoute } from './canopies/route';
import { leafFade } from './ui/motion';
import { trayStep } from './workingTray';
import { Shimmer } from './ui/Shimmer';
import type { State } from './shared';
import type { PageId } from './appRoute';
import { deleteChatForever, HandoffError, liveKey, renameSession, sessionHandoff } from './api';
import { dropQueue, useListSettled, useLiveSessions, useTitles } from './useSession';
import { composing } from './shortcuts';
import { rowKeyOf, unconfirmedPicks, type ProjectPick } from './shell';
import { dashboardActivity, holdWorking, statusWorking } from './numbers';
import { useEngines } from './ModelPicker';
import { engineOf } from './models';
import { markDeleted, mergeArchived, setRowArchived, useArchivedKeys, useDeletedKeys } from './archive';
import { openBoard } from './board/route';
import { openInbox } from './inbox/route';
import { openAutomations } from './automationsRoute';
import { openBreeze } from './breeze/route';
import { openForest } from './forest/route';
import { openInfra } from './infra/route';
import { openCloud } from './cloud/route';
import { useCloudAttention } from './cloud/attention';
import { useInfraAttention } from './infra/attention';
import { openCustomers } from './customers/route';
import { useAccountCount, useAccountOf } from './customers/accounts';
import { useLoginTag } from './loginTag';
import { seasonsNeedLook, useAttention } from './attention';
import { useFold } from './canopies/CanopiesSection';
import { hostColor, hostLabel, hostNames, localHost } from './machines';
import { useMachines } from './useMachines';
import { topicKey, useProjects } from './projects/projects';
import { ProjectRow } from './projects/ProjectRow';
import { NewProject } from './projects/NewProject';
import { MarkBadges, TagEditor } from './qol/MarkUI';
import { allTags, markFilter, moveMark, setMark, STARRED_FILTER, TAG_FILTER, useChatMarks } from './qol/chatMarks';
import { BulkBar, useChatSelection } from './qol/BulkBar';
import { Toast, type ToastMessage } from './Toast';
import { WindowedRows } from './WindowedRows';
import { byLast } from './chatOrder';
import { ChatFilterMenu, filterByLogin, fromHere, loginChoices, NO_FILTER, type ChatFilter } from './ChatFilterMenu';
import { isUnread, MARK_ALL_EVENT, markAllSeen, moveSeen, useSeen } from './qol/unread';
import { baseName, CHAT_FILTER_KEY, FILTER_KEY, inOwnProject, isListed, machineReachLabel, mergeLive, projectChoices, projectTip, type Project, type Row, statusColor, statusLabel, useWorkspaceFolders, workingChats } from './sidebarRows';
import { navCls, DeleteConfirm, HandoffConfirm, Menu, arrowNav } from './sidebarMenus';

const NO_AUTOMATIONS: Automation[] = [];
export { isListed, workingChats, mergeLive, modelLabel } from './sidebarRows';
export { NewSession as NewSessionDialog } from './NewSession';

const APPS: { id: PageId; label: string; icon: LucideIcon; open: () => void }[] = [
  { id: 'board', label: 'Board', icon: KanbanSquare, open: () => openBoard() },
  { id: 'breeze', label: 'Breeze', icon: Wind, open: openBreeze },
  { id: 'forest', label: 'Forest', icon: Trees, open: openForest },
  { id: 'infra', label: 'Infrastructure', icon: Server, open: openInfra },
  { id: 'cloud', label: 'Cloud agents', icon: Cloud, open: openCloud },
];

/** One 32 px row of the flat column. In the icon rail it is an icon with an aria-label and a pip for its badge or dot. */
function NavItem(p: { id: string; icon: LucideIcon; label: string; current: boolean; compact: boolean; onClick: () => void; badge?: number; dot?: boolean }) {
  const Icon = p.icon;
  const count = p.badge && p.badge > 0 ? p.badge : 0;
  return (
    <button type="button" data-nav data-nav-id={p.id} aria-current={p.current ? 'page' : undefined} title={p.label}
      aria-label={p.compact ? `${p.label}${count ? `, ${count}` : ''}${p.dot ? ', needs a look' : ''}` : undefined}
      onClick={p.onClick} className={`aw-nav-row${p.compact ? ' aw-nav-icon' : ''}`}>
      <Icon size={16} aria-hidden />
      {p.compact ? (count > 0 || p.dot) && <span aria-hidden className={`aw-nav-pip${p.dot ? ' is-alert' : ''}`} /> : <>
        <span className="aw-nav-label">{p.label}</span>
        {count > 0 && <span className="aw-nav-badge" data-nav-badge={p.id}>{count}</span>}
        {p.dot && <span className="aw-nav-dot" data-nav-dot={p.id} role="img" aria-label="Needs a look" />}
      </>}
    </button>
  );
}

function FoldRow(p: { id: string; icon: LucideIcon; label: string; open: boolean; onToggle: () => void }) {
  const Icon = p.icon;
  return (
    <button type="button" data-nav data-nav-fold={p.id} aria-expanded={p.open} onClick={p.onToggle} className="aw-nav-row">
      <Icon size={16} aria-hidden />
      <span className="aw-nav-label">{p.label}</span>
      <span className="aw-nav-chev"><ChevronRight size={14} aria-hidden /></span>
    </button>
  );
}

export function Sidebar(p: {
  state: State;
  /** The first server state has arrived. */
  ready: boolean;
  now: number;
  activeKey: string | null;
  /** The open page; the one place the nav marks as current. */
  page: PageId;
  settingsOpen?: boolean;
  searchKeys?: string;
  /** Opens the stats dashboard (Apps > Dashboard). */
  onDashboard: () => void;
  /** justCreated: the chat may not be in the session list yet, so the app waits for it. */
  onOpen: (key: string, justCreated?: boolean) => void;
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
  onCloseDrawer?: () => void;
  /** Settings > Archive: list archived chats alongside the active ones. */
  showArchived?: boolean;
  listFilter: string;
  onListFilter: (filter: string) => void;
  onSettings: () => void;
  footer?: ReactNode;
}) {
  const { sessions: lives, refresh } = useLiveSessions();
  const { data: enginesData } = useEngines();
  const reduce = useReducedMotion();
  const titles = useTitles();
  const attention = useAttention(p.state, lives, titles);
  const infraAttention = useInfraAttention();
  const cloudAttention = useCloudAttention();
  const accountCount = useAccountCount();
  const accountOf = useAccountOf();
  const loginTag = useLoginTag();
  const [chatFilter, setChatFilter] = useState<ChatFilter>(() => { try { return { ...NO_FILTER, ...JSON.parse(localStorage.getItem(CHAT_FILTER_KEY) ?? '{}') }; } catch { return NO_FILTER; } });
  useEffect(() => { localStorage.setItem(CHAT_FILTER_KEY, JSON.stringify(chatFilter)); }, [chatFilter]);
  const [filter, setFilterState] = useState(() => p.listFilter ?? localStorage.getItem(FILTER_KEY) ?? 'all');
  useEffect(() => { setFilterState(p.listFilter); }, [p.listFilter]);
  const setFilter = (id: string) => {
    setFilterState(id);
    p.onListFilter(id);
  };
  const [newProject, setNewProject] = useState(false);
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
  const [projectsOpen, toggleProjects] = useFold('canopy.navProjects', true);
  const [appsOpen, toggleApps] = useFold('canopy.navApps', true);
  const automations = useAutomations()?.automations ?? NO_AUTOMATIONS;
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
  // Set once an editor has saved or cancelled, so the blur from unmounting it does not save again.
  const editDone = useRef(false);
  const navRef = useRef<HTMLElement>(null);
  const listRef = navRef;

  useEffect(() => { localStorage.setItem(FILTER_KEY, filter); }, [filter]);

  const [deleteKey, setDeleteKey] = useState<string | null>(null);
  const deletedKeys = useDeletedKeys();
  const archivedKeys = useArchivedKeys();
  const listSettled = useListSettled();
  const machinesLoaded = useMachines().loaded;
  const serverProjects = useProjects();
  // Rows, counts and the machine list wait for every input that decides them, so the first list drawn is the final one.
  const ready = p.ready && listSettled && machinesLoaded && serverProjects.loaded;
  // The open chat's row: a chat started here is open as live:<id> while its row has the hook key.
  const activeKey = p.activeKey && rowKeyOf(p.activeKey, lives, p.state.sessions);
  // A project picked from the chat menu, shown until the server's next full state carries it.
  const [projectOf, setProjectOf] = useState<Record<string, ProjectPick>>({});
  // Chats keep their place: mergeLive sorts by recent activity (Home needs that), the list sorts by start time.
  const merged = useMemo(() => !ready ? [] : byLast(mergeLive(p.state, lives, titles)), [ready, p.state, lives, titles]);
  useEffect(() => { setProjectOf((m) => unconfirmedPicks(m, merged)); }, [merged, projectOf]);
  const listCtx = useMemo(() => ({ lives, sessions: p.state.sessions }), [lives, p.state.sessions]);
  const all = useMemo(() => merged
    .filter((r) => !deletedKeys[r.key] && (isListed(r, p.activeKey, listCtx) || !!marks[r.key]?.pinned))
    .map((r) => ({ ...r, ...projectOf[r.key], archived: mergeArchived(r.key, r.archived, archivedKeys) })), [merged, archivedKeys, deletedKeys, p.activeKey, marks, projectOf, listCtx]);
  // Headless runs are not chats: they never reach the list or the counts.
  // A project holds all of its chats, wherever they started; Recents lists only Canopy's unless the filter says Everywhere.
  const projectRows = useMemo(() => all.filter((r) => !r.archived && !r.headless), [all]);
  const keep = (key: string) => key === p.activeKey || !!marks[key]?.pinned;
  const rows = useMemo(() => projectRows.filter((r) => fromHere(r, chatFilter, keep)), [projectRows, chatFilter, p.activeKey, marks]);
  useEffect(() => {
    const markAll = () => markAllSeen(Object.fromEntries(all.map((r) => [r.key, r.last])));
    window.addEventListener(MARK_ALL_EVENT, markAll);
    return () => window.removeEventListener(MARK_ALL_EVENT, markAll);
  }, [all]);
  const archived = useMemo(() => all.filter((r) => r.archived && !r.headless && fromHere(r, chatFilter, keep)), [all, chatFilter, p.activeKey, marks]);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  // A file link in a chat that could not open says why here (markdown.tsx).
  useEffect(() => {
    const show = (e: Event) => setToast({ id: Date.now(), text: String((e as CustomEvent).detail) });
    window.addEventListener('canopy:toast', show);
    return () => window.removeEventListener('canopy:toast', show);
  }, []);
  const toastId = useRef(0);
  const notify = (text: string, undo?: () => void) => setToast({ id: ++toastId.current, text, undo });
  const setArchived = (r: Row, on: boolean, quiet = false) => {
    if (on && !quiet) notify('Chat archived', () => setArchived(r, false));
    const closeTab = on && r.key === activeKey && p.page === 'chat';
    const tab = p.activeKey;
    void setRowArchived(r, on, refresh, (e) => notify(`Could not ${on ? 'archive' : 'unarchive'} chat: ${e instanceof Error ? e.message : String(e)}`))
      .then((ok) => { if (ok && closeTab) window.dispatchEvent(new CustomEvent('canopy:close-tabs', { detail: { key: tab, mode: 'this' } })); });
  };
  const setProject = (r: Row, name: string | null, root: string | null) => {
    fetch('api/chats/project', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: r.key, name, root }) })
      .then(async (res) => { if (!res.ok) throw new Error((await res.text()) || `${res.status}`); })
      .then(() => setProjectOf((m) => {
        const { [r.key]: _, ...rest } = m;
        return name && root ? { ...rest, [r.key]: { project: name, root } } : rest;
      }), (e) => notify(`Could not move chat to project: ${e instanceof Error ? e.message : String(e)}`));
  };
  // Chats with any working agent, parent or subagent, in the last 30 minutes: the same rule Home uses for "N agents in M chats".
  const workingKeys = useMemo(() => new Set(workingChats(rows, dashboardActivity(p.state, lives, p.now).chats, p.now, p.activeKey, listCtx).map((c) => c.key)), [rows, p.state, lives, p.now, p.activeKey, listCtx]);
  const traySeen = useRef(new Map<string, number>()).current;
  const heldKeys = holdWorking(rows, new Set(rows.filter((r) => workingKeys.has(r.key) || statusWorking(r, p.now)).map((r) => r.key)), traySeen, p.now);
  const sessionsByKey = useMemo(() => new Map(Object.values(p.state.sessions).map((s) => [s.key, s])), [p.state]);
  // One project per machine, kept in projects.json on the server. Without that API, each machine still gets a plain entry.
  const machineProjects: Project[] = ready ? hostNames().flatMap((h) => {
    const sps = serverProjects.available ? serverProjects.projects.filter((x) => x.host === h)
      : [{ id: h, host: h, name: hostLabel(h), folder: null, color: null, logo: null, logoRev: 0, pinned: false, archived: false, isLocal: h === localHost() }];
    return sps.filter((sp) => !sp.archived).map((sp) => ({ id: sp.id, name: sp.name, host: h, sp }));
  }).sort((a, b) => Number(!!b.sp?.pinned) - Number(!!a.sp?.pinned)) : [];
  const localFolder = (x: Project) => x.sp?.folders?.[localHost()] ?? (x.sp?.isLocal ? x.sp.folder : null) ?? null;
  // A topic project has no folder; its page is keyed by its id.
  const pageKey = (x: Project) => localFolder(x) ?? (x.sp?.topic ? topicKey(x.id) : null);
  // A project whose folder is a registered Foreman workspace is covered by Customers.
  const isWorkspace = useWorkspaceFolders(machineProjects.flatMap((x) => localFolder(x) ?? []));
  const navProjects = machineProjects.filter((x) => !isWorkspace(localFolder(x)));
  // The filter button picks archived or not and which stages show; the Archived page keeps its own meaning.
  const show = chatFilter.show === 'active' && p.showArchived ? 'both' : chatFilter.show;
  const base = show === 'archived' ? archived : show === 'both' ? [...rows, ...archived] : rows;
  const picked = filter === 'archived' ? archived : markFilter(filter, base, marks) ?? base;
  // A chat whose worker runs on after its own turn ended is working here too.
  const tagChoices = useMemo(() => allTags(marks), [marks]);
  const loginOf = (r: { account?: string | null }) => loginTag(r.account);
  const loginOptions = loginChoices(loginOf, base);
  const staged = chatFilter.stages.length ? picked.filter((r) => chatFilter.stages.includes(heldKeys.has(r.key) ? 'working' : r.status)) : picked;
  const tagged = chatFilter.tags.length ? staged.filter((r) => chatFilter.tags.some((t) => marks[r.key]?.tags?.includes(t))) : staged;
  const scoped = filterByLogin(tagged, chatFilter.logins, loginOf);
  const shown = useMemo(() => {
    // Pinned chats lead the list; the sort is stable, so start order holds inside each group.
    // The list shows the most recent chat first.
    return [...scoped].reverse().sort((a, b) => Number(!!marks[b.key]?.pinned) - Number(!!marks[a.key]?.pinned));
  }, [scoped, marks]);
  const bulk = useChatSelection(useMemo(() => shown.map((r) => r.key), [shown]));
  const heading = filter === 'archived' ? 'Archived' : filter === STARRED_FILTER ? 'Starred' : filter.startsWith(TAG_FILTER) ? `#${filter.slice(TAG_FILTER.length)}` : 'Recents';

  // Opacity only: a layout (FLIP) or y transform leaves reordered rows drawn over each other mid-move.
  const rowFade = reduce ? { duration: 0 } : leafFade;
  const rowVariants = { hidden: { opacity: 0 }, shown: { opacity: 1, transition: rowFade }, exit: { opacity: 0, transition: rowFade } };
  const navCompact = !!p.navRail;
  const me = useTeamMe();
  // One item is current at a time, and only when no Settings sheet covers the page.
  const cur = p.settingsOpen ? null : p.page;
  const pageFolder = useProjectRoute();
  const pageOwner = pageFolder ? machineProjects.find((x) => pageKey(x) === pageFolder) : undefined;
  const slash = (f: string) => f.split(String.fromCharCode(92)).join('/').replace(/\/+$/, '');
  // Automations run on this machine, so each sits under the project with the deepest local folder holding its cwd.
  const autosOf = (x: Project) => automations.filter((a) =>
    machineProjects.filter((q) => localFolder(q) && inFolder(a.cwd, localFolder(q))).sort((q, r) => localFolder(r)!.length - localFolder(q)!.length)[0] === x);
  useEffect(() => {
    publishProjectPage(pageOwner ? { folder: pageFolder!, name: pageOwner.name, rows: projectRows.filter((r) => inOwnProject(r, pageOwner, machineProjects)), automations: autosOf(pageOwner),
      nested: machineProjects.flatMap((y) => { const f = localFolder(y); return f && y !== pageOwner && inFolder(f, pageFolder!) ? [slash(f).slice(slash(pageFolder!).length + 1)].filter(Boolean) : []; }) } : null);
  });

  // Folding the nav closes the New project form: the nav goes inert, but the portaled form would not.
  useEffect(() => { if (p.navOpen === false) setNewProject(false); }, [p.navOpen]);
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
    // handoffBody throws for a chat that cannot move; inside the chain that reaches catch and finally.
    void Promise.resolve().then(() => sessionHandoff(handoffBody(r, to, skipGit)))
      .then((info) => {
        setHandoffConfirm(null);
        closeMenu(false);
        void refresh();
        // The moved chat can be new to the server; open it as just created so the app waits for it.
        p.onOpen(liveKey(info.id), true);
      })
      .catch((e: unknown) => {
        if (e instanceof HandoffError && e.code === 'no-remote' && !skipGit) {
          // The menu's outside-press handler would close this card on the first click, so the menu goes.
          setHandoffConfirm({ key: r.key, to, folder: baseName(r.cwd) || r.cwd });
          setMenuKey(null);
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
      if (next) focusKey(next); else listRef.current?.querySelector<HTMLElement>('[data-nav-id="new-chat"]')?.focus();
      if (r.live) dropQueue(r.live.id);
      markDeleted(r.key);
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
    if (r.live) renameSession(r.live.id, t).then(() => setMark(r.key, { title: undefined }), (e) => {
      // Open the editor again with the new title so it can be saved again.
      notify(`Could not rename chat: ${e instanceof Error ? e.message : String(e)}`);
      setDraft(t);
      setRenaming(r.key);
    }).finally(refresh);
    else setMark(r.key, { title: t });
  };

  // Every chat row in the order it is drawn.
  const navKeys = shown.map((r) => r.key);
  navKeysRef.current = navKeys;
  const tabKey = rovingKey && navKeys.includes(rovingKey) ? rovingKey : activeKey && navKeys.includes(activeKey) ? activeKey : navKeys[0];

  const tile = (r: Row) => {
    const active = r.key === activeKey && cur === 'chat';
    const isWorkingRow = heldKeys.has(r.key);
    const unread = !active && isUnread(seen, r.key, r.last, r.status);
    const step = isWorkingRow ? trayStep(r.tool, sessionsByKey.get(r.key)) : '';
    const account = accountOf(r.cwd);
    const login = loginTag(r.account);
    // Account, login and tags are metadata: they live in the hover tip, not on the row.
    const meta = [account?.key, login && `#${login}`, ...(marks[r.key]?.tags ?? []).map((t) => `#${t}`)].filter(Boolean).join('  ');
    const tip = [r.title, step, projectTip(r), meta].filter(Boolean).join('\n');
    return (
      <motion.div key={r.key} data-row={r.key} variants={rowVariants} initial="hidden" animate="shown" exit="exit" className="group relative"
          onFocus={() => setRovingKey(r.key)}
          onContextMenu={(e) => {
          e.preventDefault();
          if (!TEAM) setMenuKey(r.key);
        }}
      >
        {renaming === r.key ? (
          <div className="rounded-[var(--radius-m)] bg-[var(--raised)] p-3">
            <input
              autoFocus
              aria-label="Chat title"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onFocus={(e) => { editDone.current = false; e.currentTarget.select(); }}
              onBlur={() => { if (!editDone.current) finishRename(r, true); }}
              onKeyDown={(e) => {
                const enter = e.key === 'Enter' && !composing(e.nativeEvent);
                if (enter || (e.key === 'Escape' && !composing(e.nativeEvent))) { editDone.current = true; finishRename(r, enter); refocusTile(r.key); }
              }}
              className="h-7 w-full rounded-[4px] border border-border bg-transparent px-2 text-[14px] text-text"
            />
          </div>
        ) : (
          <button
            type="button"
            data-nav
            data-chat={r.key}
            data-status={isWorkingRow ? 'working' : r.status}
            tabIndex={r.key === tabKey ? 0 : -1}
            data-selected={bulk.has(r.key) || undefined}
            draggable
            onDragStart={(e) => { e.dataTransfer.setData('text/canopy-chat', r.key); e.dataTransfer.effectAllowed = 'move'; }}
            aria-current={active ? 'page' : undefined}
            title={tip}
            onClick={(e) => { if (!bulk.click(e, r.key, tileOrder())) p.onOpen(r.key); }}
            onKeyDown={(e) => {
              const order = navKeysRef.current;
              const at = order.indexOf(r.key);
              if (!TEAM && (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey) || e.key === 'ArrowRight')) {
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
            className={`aw-chat-btn${active ? ' is-on' : ''}`}
          >
            <span className={`cn-dot${isWorkingRow ? ' is-busy' : !(r.status === 'waiting' || r.status === 'stale') ? ' is-none' : ''}`} style={!isWorkingRow && (r.status === 'waiting' || r.status === 'stale') ? { background: statusColor(r.status) } : undefined} aria-hidden />
            <span className={`aw-chat-title${unread ? ' is-unread' : ''}`}>
              {bulk.has(r.key) && <span className="sr-only">Selected: </span>}
              {unread && <span className="aw-unread-dot" role="img" aria-label="New reply" />}{isWorkingRow ? <Shimmer>{r.title}</Shimmer> : r.title}
            </span>
            {(isWorkingRow || r.status === 'waiting' || r.status === 'stale') && <span className="sr-only">{statusLabel(isWorkingRow ? 'working' : r.status)}</span>}
            <MarkBadges chatKey={r.key} />
          </button>
        )}
        {!TEAM && renaming !== r.key && (
          <div className="aw-chat-actions absolute right-1 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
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
            archived={!!r.archived}
            onArchive={(on) => {
              if (on) { const order = navKeysRef.current; const i = order.indexOf(r.key); const next = order[i + 1] ?? order[i - 1]; if (next) focusKey(next); }
              setArchived(r, on);
            }}
            onRequestDelete={() => setDeleteKey(r.key)}
            chatKey={r.key}
            last={r.last}
            status={r.status}
            projects={projectChoices(machineProjects, r.host)}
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
            onProject={(name, root) => setProject(r, name, root)}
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

  useLayoutEffect(() => { runPendingFocus(); });

  const unreadShown = shown.some((r) => r.key !== activeKey && isUnread(seen, r.key, r.last, r.status));
  const heights = useRef(new Map<string, number>()).current;
  const forced = new Set([tabKey, rovingKey, menuKey, renaming, deleteKey, tagging].filter((k): k is string => !!k));
  const online = (h: string) => { const reach = machineReachLabel(h, enginesData, rows); return reach !== 'Offline' && reach !== 'No data'; };
  // Collapse and Expand swap places; focus follows the press to its counterpart.
  const focusCounterpart = (attr: string) => requestAnimationFrame(() => requestAnimationFrame(() => (navRef.current?.querySelector<HTMLElement>(`[${attr}]`) ?? document.querySelector<HTMLElement>('.aw-reopen-btn'))?.focus()));
  const activeRow = activeKey ? rows.find((r) => r.key === activeKey) : undefined;
  const newChatCurrent = cur === 'home';
  const item = (id: string, icon: LucideIcon, label: string, onClick: () => void, extra?: { badge?: number; dot?: boolean }) =>
    <NavItem id={id} icon={icon} label={label} current={cur === id} compact={navCompact} onClick={onClick} {...extra} />;

  return (
    <nav ref={navRef} aria-label="Canopy" inert={p.navOpen === false} onKeyDown={arrowNav(navRef)} className={`aw-nav flex h-full min-h-0 flex-col border-r border-border${navCompact ? ' is-compact' : ''}`}>
        <div className="aw-nav-head">
          {navCompact && p.navCollapsed ? <IconButton icon={PanelLeftOpen} label="Expand menu" data-nav-expand onClick={() => { p.onExpandNav?.(); focusCounterpart('data-nav-collapse'); }} /> : <>
          {navCompact && p.onPinNav && (
            <IconButton
              icon={Pin}
              label={p.navPinned ? 'Unpin menu open' : 'Pin menu open'}
              active={!!p.navPinned}
              onClick={p.onPinNav}
            />
          )}
          {p.onCollapseNav && <IconButton icon={PanelLeftClose} label={navCompact ? 'Hide menu' : 'Collapse menu'} data-nav-collapse onClick={() => { p.onCollapseNav?.(); focusCounterpart('data-nav-expand'); }} />}
          </>}
        </div>
        <div className={`aw-nav-stack ${navCompact ? 'px-1' : 'px-3'}`}>
          {navCompact ? (
            <NavItem id="new-chat" icon={Plus} label="New chat" current={newChatCurrent} compact onClick={p.onNewChat} />
          ) : (
            <Button variant="primary" icon={Plus} data-nav data-nav-id="new-chat" aria-current={newChatCurrent ? 'page' : undefined} onClick={p.onNewChat} className="aw-nav-btn">New chat</Button>
          )}
          {navCompact ? (
            <NavItem id="search" icon={Search} label="Search" current={false} compact onClick={p.onSearch} />
          ) : (
            <Button icon={Search} data-nav data-nav-id="search" title="Search" onClick={p.onSearch} className="aw-nav-btn">
              <span className="aw-nav-label text-text-2">Search</span>
              {p.searchKeys && <span className="aw-nav-kbd">{p.searchKeys}</span>}
            </Button>
          )}
        </div>

        <div className="aw-nav-scroll min-h-0 flex-1 overflow-y-auto">
          <div className={`aw-nav-stack pt-2 ${navCompact ? 'px-1' : 'px-3'}`}>
            {TEAM ? me?.can.readAudit && item('audit', ShieldCheck, 'Audit', openAudit) : <>
              {item('inbox', Inbox, 'Inbox', () => openInbox(), { badge: attention.total })}
              {item('automations', RefreshCw, 'Seasons', openAutomations, { dot: seasonsNeedLook(automations) })}
              {accountCount !== null && item('customers', Users, 'Customers', () => openCustomers(), { badge: accountCount })}
              {!navCompact && <>
                <FoldRow id="projects" icon={Folder} label="Projects" open={projectsOpen} onToggle={toggleProjects} />
                {projectsOpen && ready && (
                  <div className="aw-nav-nest" data-nav-group="projects">
                    {navProjects.map((x) => {
                      const mine = projectRows.filter((r) => inOwnProject(r, x, machineProjects));
                      const f = pageKey(x);
                      return x.sp && <ProjectRow key={x.id} project={x.sp} selected={cur === 'project' && !!f && f === pageFolder} folded={p.navOpen === false} online={online(x.host!)} editor={serverProjects.editor}
                        fallbackColor={hostColor(x.host!)} count={mine.length} busy={mine.filter((r) => workingKeys.has(r.key)).length} className={navCls} onSelect={() => { if (f) openProjectPage(f); }} />;
                    })}
                    {serverProjects.available && <>
                      <button type="button" data-nav data-nav-id="new-project" aria-haspopup="dialog" aria-expanded={newProject} onClick={() => setNewProject((o) => !o)} className="aw-nav-row">
                        <Plus size={16} aria-hidden /><span className="aw-nav-label">New project</span>
                      </button>
                      {newProject && <NewProject onClose={() => setNewProject(false)} onCreated={(sp) => { const f = sp.folders?.[localHost()] ?? sp.folder ?? (sp.topic ? topicKey(sp.id) : null); if (f) openProjectPage(f); }} />}
                    </>}
                  </div>
                )}
                <FoldRow id="apps" icon={LayoutGrid} label="Apps" open={appsOpen} onToggle={toggleApps} />
              </>}
              {(navCompact || appsOpen) && (
                <div className={navCompact ? 'aw-nav-stack' : 'aw-nav-nest'} data-nav-group="apps">
                  {item('dashboard', LayoutDashboard, 'Dashboard', p.onDashboard)}
                  {APPS.map((a) => item(a.id, a.icon, a.label, a.open, a.id === 'infra' ? { badge: infraAttention.systems } : a.id === 'cloud' ? { badge: cloudAttention } : undefined))}
                </div>
              )}
            </>}
            {navCompact && activeRow && cur === 'chat' && (
              <button type="button" data-nav data-rail-chat={activeRow.key} aria-current="page" aria-label={`Current chat: ${activeRow.title}`} title={activeRow.title} onClick={() => p.onOpen(activeRow.key)} className="aw-nav-row aw-nav-icon">
                <MessageSquare size={16} aria-hidden />
              </button>
            )}
          </div>

          {ready && !navCompact && (
            <div className="px-3" data-nav-recents role="group" aria-label={heading}>
              <div className="aw-nav-recents">
                <span>{heading}</span>
                <span className="aw-nav-section-actions">
                  {unreadShown && <IconButton icon={CheckCheck} label="Mark all as read" onClick={() => markAllSeen(Object.fromEntries(shown.map((r) => [r.key, r.last])))} />}
                  <ChatFilterMenu value={chatFilter} onChange={setChatFilter} tags={tagChoices} logins={loginOptions} />
                  {filter !== 'all' && <IconButton icon={MessagesSquare} label="All chats" onClick={() => setFilter('all')} />}
                </span>
              </div>
              {shown.length === 0 && (
                <div className="flex flex-col items-start gap-2 px-3 py-4 text-[13px] text-text-2">
                  <p className="m-0">{filter === 'archived' ? 'No archived chats.' : filter === STARRED_FILTER ? 'No starred chats. Star one from its menu.' : 'No chats here yet.'}</p>
                </div>
              )}
              <WindowedRows rows={shown} forced={forced} heights={heights} render={tile} />
            </div>
          )}
        </div>

        <BulkBar keys={bulk.selected} lastOf={(k) => all.find((r) => r.key === k)?.last ?? Date.now()} onClear={bulk.clear}
          onArchive={(keys) => {
            const hit = all.filter((r) => keys.includes(r.key));
            for (const r of hit) setArchived(r, true, true);
            notify(hit.length === 1 ? 'Chat archived' : `${hit.length} chats archived`, () => { for (const r of hit) setArchived(r, false, true); });
          }} />
        {toast && <Toast toast={toast} onClose={() => setToast((t) => (t?.id === toast.id ? null : t))} />}
        <div className={`mt-auto py-2 ${navCompact ? 'flex flex-col items-center gap-1 px-1' : 'px-3'}`}>
          {navCompact ? (
            TEAM ? <IconButton icon={LogOut} label="Sign out" onClick={() => void signOut()} />
              : <IconButton icon={Settings} label="Settings" data-nav-id="settings" aria-current={p.settingsOpen ? 'page' : undefined} onClick={p.onSettings} />
          ) : (
            <div className="aw-nav-profile" data-nav-profile>
              <span className="aw-nav-avatar text-[length:var(--fs-chip)]" aria-hidden>{(me?.name || me?.email || 'Canopy').charAt(0).toUpperCase()}</span>
              <span className="aw-nav-label min-w-0 leading-tight">
                <span className="block truncate">{me?.name || me?.email || 'Canopy'}</span>
                {TEAM && <span className="block text-[length:var(--fs-meta)] capitalize text-text-2">{me?.role ?? ''}</span>}
              </span>
              {!TEAM && p.footer}
              {TEAM ? <IconButton icon={LogOut} label="Sign out" onClick={() => void signOut()} />
                : <IconButton icon={Settings} label="Settings" data-nav-id="settings" aria-current={p.settingsOpen ? 'page' : undefined} onClick={p.onSettings} />}
            </div>
          )}
        </div>
    </nav>
  );
}
