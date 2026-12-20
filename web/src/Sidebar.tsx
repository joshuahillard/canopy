import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { CheckCheck, ChevronRight, PanelLeftClose, PanelLeftOpen, Folder, FolderPlus, Inbox, KanbanSquare, LogOut, MessagesSquare, MoreHorizontal, Pin, Plus, Search, Server, Settings, ShieldCheck, Trees, Wind, Workflow } from 'lucide-react';
import { TEAM, openAudit, signOut, useAuditRoute, useTeamMe } from './team';
import { BodyPortal, IconButton, Segmented } from './ui';
import { useAutomations } from './automations/api';
import type { Automation } from './automations/model';
import { ProjectAutomations } from './projects/ProjectAutomations';
import { inFolder } from './projects/folder';
import { publishProjectPage } from './projects/pageData';
import { openProjectPage, useProjectRoute } from './canopies/route';
import { leafFade, leafSpring, leafStagger } from './ui/motion';
import { CanopyMark } from './CanopyMark';
import { trayStep } from './workingTray';
import { Shimmer } from './ui/Shimmer';
import type { State } from './shared';
import { fmtElapsed } from './sessions';
import { deleteChatForever, HandoffError, liveKey, renameSession, sessionHandoff } from './api';
import { dropQueue, useListSettled, useLiveSessions, useTitles } from './useSession';
import { composing } from './shortcuts';
import { rowKeyOf, unconfirmedPicks, type ProjectPick } from './shell';
import { dashboardActivity, holdWorking, statusWorking } from './numbers';
import { DUCK_YELLOW, DuckArt, WorkingDuck } from './mascot/Duck';
import { useEngines } from './ModelPicker';
import { engineOf } from './models';
import { useConnectors } from './connectors/api';
import { ConnectorIcon } from './connectors/ConnectorIcon';
import { useInboxUnread } from './inbox/useInboxUnread';
import { markDeleted, mergeArchived, setRowArchived, useArchivedKeys, useDeletedKeys } from './archive';
import { openBoard, useBoardRoute } from './board/route'; // board lane
import { openInbox, useInboxRoute } from './inbox/route';
import { openAutomations, useAutomationsRoute } from './automationsRoute';
import { openBreeze, useBreezeRoute } from './breeze/route';
import { openForest, useForestRoute } from './forest/route';
import { openInfra, useInfraRoute } from './infra/route';
import { useInfraAttention } from './infra/attention';
import { CanopiesSection, FoldTitle, useFold } from './canopies/CanopiesSection';
import { hostColor, hostLabel, hostNames, localHost } from './machines';
import { useMachines } from './useMachines';
import { useProjects } from './projects/projects';
import { ProjectIcon, ProjectRow } from './projects/ProjectRow';
import { NewProject } from './projects/NewProject';
import { MarkBadges, TagEditor } from './qol/MarkUI';
import { allTags, markFilter, moveMark, setMark, STARRED_FILTER, TAG_FILTER, useChatMarks } from './qol/chatMarks';
import { BulkBar, useChatSelection } from './qol/BulkBar';
import { filterByQuery } from './listFilter';
import { Toast, type ToastMessage } from './Toast';
import { AttentionBubble } from './AttentionBubble';
import { WindowedRows } from './WindowedRows';
import { byLast, byStarted } from './chatOrder';
import { ChatFilterMenu, NO_FILTER, type ChatFilter } from './ChatFilterMenu';
import { isUnread, MARK_ALL_EVENT, markAllSeen, moveSeen, useSeen } from './qol/unread';
import { ago, baseName, breakable, CHAT_FILTER_KEY, FILTER_KEY, FOLDER_OF_KEY, FOLDERS_KEY, inClosestProject, loadProjects, machineReachLabel, ModelLogo, type Project, PROJECTS_KEY, readJson, type Row, statusColor, statusLabel, wordCut, isListed, workingChats, mergeLive, modelLabel, projectChoices, projectTip } from './sidebarRows';
import { navCls, type ChatFolder, DeleteConfirm, HandoffConfirm, Menu, ProjectMenu, arrowNav, Count } from './sidebarMenus';

const NO_AUTOMATIONS: Automation[] = [];
export { isListed, workingChats, mergeLive, modelLabel } from './sidebarRows';
export { NewSession as NewSessionDialog } from './NewSession';


const COLLAPSED_KEY = 'canopy.projectsCollapsed';
/** Rows run least recent first, so the newest chat with a folder is the last one. */
const newestCwd = (rows: Row[]) => [...rows].reverse().find((r) => r.cwd)?.cwd;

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
  const [query, setQuery] = useState('');
  const inboxUnread = useInboxUnread();
  const infraAttention = useInfraAttention();
  const [chatFilter, setChatFilter] = useState<ChatFilter>(() => { try { return { ...NO_FILTER, ...JSON.parse(localStorage.getItem(CHAT_FILTER_KEY) ?? '{}') }; } catch { return NO_FILTER; } });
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
  const railNewRef = useRef<HTMLDivElement>(null);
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
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  // Projects start open; a collapsed project is remembered here.
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>(() => readJson(COLLAPSED_KEY, {}));
  useEffect(() => { localStorage.setItem(COLLAPSED_KEY, JSON.stringify(collapsed)); }, [collapsed]);
  const [projectsOpen, toggleProjects] = useFold('canopy.projectsSectionFolded');
  const [chatsOpen, toggleChats] = useFold('canopy.chatsSectionFolded');
  const toggleProject = (id: string) => setCollapsed((c) => ({ ...c, [id]: !c[id] }));
  const [autoTab, setAutoTab] = useState<Record<string, boolean>>({});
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
  const [folders, setFolders] = useState<ChatFolder[]>(() => readJson(FOLDERS_KEY, []));
  const [folderOf, setFolderOf] = useState<Record<string, string>>(() => readJson(FOLDER_OF_KEY, {}));
  const [folderEdit, setFolderEdit] = useState<string | null>(null);
  const [folderMenu, setFolderMenu] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const titles = useTitles();
  const navRef = useRef<HTMLElement>(null);
  const listRef = navRef;

  useEffect(() => { localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects)); }, [projects]);
  useEffect(() => { localStorage.setItem(FILTER_KEY, filter); }, [filter]);

  useEffect(() => { localStorage.setItem(FOLDERS_KEY, JSON.stringify(folders)); }, [folders]);
  useEffect(() => { localStorage.setItem(FOLDER_OF_KEY, JSON.stringify(folderOf)); }, [folderOf]);
  const [deleteKey, setDeleteKey] = useState<string | null>(null);
  const deletedKeys = useDeletedKeys();
  const archivedKeys = useArchivedKeys();
  const listSettled = useListSettled();
  const machinesLoaded = useMachines().loaded;
  const serverProjects = useProjects();
  // Rows, counts, the machine list and the working tray wait for every input that decides them, so the first list drawn is the final one.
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
  // Headless runs are not chats: they never reach the list, the working tray or the counts.
  const rows = useMemo(() => all.filter((r) => !r.archived && !r.headless), [all]);
  useEffect(() => {
    const markAll = () => markAllSeen(Object.fromEntries(all.map((r) => [r.key, r.last])));
    window.addEventListener(MARK_ALL_EVENT, markAll);
    return () => window.removeEventListener(MARK_ALL_EVENT, markAll);
  }, [all]);
  const archived = useMemo(() => all.filter((r) => r.archived && !r.headless), [all]);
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
    const closeTab = on && r.key === activeKey && !p.home;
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
  // A chat stays in the working tray until its turn ends (its own status), not only while recent activity counts it.
  const traySeen = useRef(new Map<string, number>()).current;
  const heldKeys = holdWorking(rows, new Set(rows.filter((r) => workingKeys.has(r.key) || statusWorking(r, p.now)).map((r) => r.key)), traySeen, p.now);
  const working = byStarted(rows.filter((r) => heldKeys.has(r.key)));
  const sessionsByKey = useMemo(() => new Map(Object.values(p.state.sessions).map((s) => [s.key, s])), [p.state]);
  const waiting = rows.filter((r) => r.status === 'waiting');
  // One project per machine, kept in projects.json on the server. Without that API, each machine still gets a plain entry.
  const machineProjects: Project[] = ready ? hostNames().flatMap((h) => {
    const sps = serverProjects.available ? serverProjects.projects.filter((x) => x.host === h)
      : [{ id: h, host: h, name: hostLabel(h), folder: null, color: null, logo: null, logoRev: 0, pinned: false, archived: false, isLocal: h === localHost() }];
    return sps.filter((sp) => !sp.archived).map((sp) => ({ id: sp.id, name: sp.name, host: h, sp }));
  }).sort((a, b) => Number(!!b.sp?.pinned) - Number(!!a.sp?.pinned)) : [];
  const customProjects = ready ? projects.filter((x) => !x.host) : [];
  const project = [...machineProjects, ...customProjects].find((x) => x.id === filter);
  // The filter button picks archived or not and which stages show; Inbox and the Archived page keep their own meaning.
  const show = chatFilter.show === 'active' && p.showArchived ? 'both' : chatFilter.show;
  const base = show === 'archived' ? archived : show === 'both' ? [...rows, ...archived] : rows;
  const picked = filter === 'archived' ? archived : markFilter(filter, base, marks) ?? base;
  // A chat whose worker runs on after its own turn ended is working here too, as in the Working tray.
  const tagChoices = useMemo(() => allTags(marks), [marks]);
  const staged = chatFilter.stages.length ? picked.filter((r) => chatFilter.stages.includes(heldKeys.has(r.key) ? 'working' : r.status)) : picked;
  const scoped = chatFilter.tags.length ? staged.filter((r) => chatFilter.tags.some((t) => marks[r.key]?.tags?.includes(t))) : staged;
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const hit = filterByQuery(scoped, q, (r) => `${r.title} ${r.host} ${r.project} ${r.branch ?? ''} ${(marks[r.key]?.tags ?? []).map((t) => `#${t}`).join(' ')}`);
    // Pinned chats lead the list; the sort is stable, so start order holds inside each group.
    // The list shows the most recent chat first; the Working card keeps the rows' own order (least recent first).
    return [...hit].reverse().sort((a, b) => Number(!!marks[b.key]?.pinned) - Number(!!marks[a.key]?.pinned));
  }, [scoped, query, marks]);
  const bulk = useChatSelection(useMemo(() => shown.map((r) => r.key), [shown]));
  const heading = filter === 'archived' ? 'Archived' : filter === STARRED_FILTER ? 'Starred' : filter.startsWith(TAG_FILTER) ? `#${filter.slice(TAG_FILTER.length)}` : '';

  const machinesLegend = `Host dots on chat tiles: ${hostNames().map(hostLabel).join(', ')}.`;

  // Opacity only: a layout (FLIP) or y transform leaves reordered rows drawn over each other mid-move.
  const rowFade = reduce ? { duration: 0 } : leafFade;
  const rowVariants = { hidden: { opacity: 0 }, shown: { opacity: 1, transition: rowFade }, exit: { opacity: 0, transition: rowFade } };
  const navCompact = !!p.navRail;
  const toolConnectors = (useConnectors().list ?? []).filter((c) => c.group !== 'Models' && c.id !== 'github' && c.id !== 'linear' && c.status.signedIn);
  const boardOpen = useBoardRoute().open; // board lane
  const autoOn = useAutomationsRoute() && !boardOpen && !p.settingsOpen;
  const breezeOn = useBreezeRoute() && !boardOpen && !p.settingsOpen;
  const auditOn = useAuditRoute();
  const me = useTeamMe();
  const forestOn = useForestRoute() && !boardOpen && !p.settingsOpen;
  const infraOn = useInfraRoute() && !boardOpen && !p.settingsOpen;
  // One menu item lights at a time: an open page (Settings, Board) wins over the list filter, which wins over Home.
  const boardOn = boardOpen && !p.settingsOpen;
  const inboxOn = useInboxRoute().open && !boardOpen && !p.settingsOpen;
  const navFilter = boardOpen || inboxOn || autoOn || breezeOn || forestOn || infraOn || auditOn || p.settingsOpen ? '' : filter;
  const homeOn = p.home && navFilter !== '' && !['archived', STARRED_FILTER].includes(navFilter);

  // Folding the nav closes the rail's New project form: the nav goes inert, but the portaled form would not.
  useEffect(() => { if (p.navOpen === false) setNewProject(false); }, [p.navOpen]);
  // Escape, Cancel and a create with focus still in the form return focus to the rail button; an outside click leaves it where the user clicked.
  const closeRailNew = (byKey?: boolean) => {
    setNewProject(false);
    if (byKey) requestAnimationFrame(() => railNewRef.current?.querySelector<HTMLElement>('button')?.focus());
  };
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
      if (next) focusKey(next); else listRef.current?.querySelector<HTMLElement>('input[type=search]')?.focus();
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
      onFocus={(e) => { editDone.current = false; e.currentTarget.select(); }}
      onBlur={() => { if (!editDone.current) finishProject(true); }}
      onKeyDown={(e) => {
        const enter = e.key === 'Enter' && !composing(e.nativeEvent);
        if (enter || (e.key === 'Escape' && !composing(e.nativeEvent))) { editDone.current = true; finishProject(enter); }
      }}
      className="h-7 min-w-0 flex-1 rounded-[4px] border border-border bg-transparent px-2 text-[13px] text-text placeholder:text-text-3"
    />
  );

  const grouped = !query.trim() && filter !== 'archived';
  const loose = grouped ? shown.filter((r) => marks[r.key]?.pinned || !folders.some((f) => f.id === folderOf[r.key])) : shown;
  const pinnedRows = grouped ? loose.filter((r) => marks[r.key]?.pinned) : [];
  const looseRows = grouped ? loose.filter((r) => !marks[r.key]?.pinned) : loose;
  const insideOf = (f: ChatFolder) => shown.filter((r) => folderOf[r.key] === f.id && !marks[r.key]?.pinned);
  // Each chat sits under the first project that owns it; the rest have no project. The Archived view stays a flat list.
  const treeOn = filter !== 'archived';
  const claimed = new Set<string>();
  const allProjects = [...machineProjects, ...customProjects];
  const groups = treeOn ? allProjects.map((x) => {
    const rs = looseRows.filter((r) => !claimed.has(r.key) && inClosestProject(r, x, allProjects));
    for (const r of rs) claimed.add(r.key);
    return { x, rs, open: !!query.trim() || !collapsed[x.id] };
  }).filter((g) => !query.trim() || g.rs.length) : [];
  // Automations run on this machine, so each sits under the project with the deepest local folder holding its cwd.
  const localFolder = (x: (typeof allProjects)[number]) => x.sp?.folders?.[localHost()] ?? (x.sp?.isLocal ? x.sp.folder : null) ?? null;
  const autosOf = (x: (typeof allProjects)[number]) => automations.filter((a) =>
    allProjects.filter((p) => localFolder(p) && inFolder(a.cwd, localFolder(p))).sort((p, q) => localFolder(q)!.length - localFolder(p)!.length)[0] === x);
  const slash = (f: string) => f.split(String.fromCharCode(92)).join('/').replace(/\/+$/, '');
  const pageFolder = useProjectRoute();
  const pageOwner = pageFolder ? allProjects.find((x) => localFolder(x) === pageFolder) : undefined;
  useEffect(() => {
    publishProjectPage(pageOwner ? { folder: pageFolder!, name: pageOwner.name, rows: rows.filter((r) => inClosestProject(r, pageOwner, allProjects)), automations: autosOf(pageOwner),
      nested: allProjects.flatMap((y) => { const f = localFolder(y); return f && y !== pageOwner && inFolder(f, pageFolder!) ? [slash(f).slice(slash(pageFolder!).length + 1)].filter(Boolean) : []; }) } : null);
  });
  const orphanRows = treeOn ? looseRows.filter((r) => !claimed.has(r.key)) : looseRows;
  // Every chat row in the order it is drawn: pinned, open folders, open projects, then chats with no project.
  const navKeys = [
    ...pinnedRows.map((r) => r.key),
    ...(grouped ? folders.filter((f) => f.open).flatMap((f) => insideOf(f).map((r) => r.key)) : []),
    ...groups.filter((g) => g.open).flatMap((g) => g.rs.map((r) => r.key)),
    ...(chatsOpen || query ? orphanRows.map((r) => r.key) : []),
  ];
  navKeysRef.current = navKeys;
  const tabKey = rovingKey && navKeys.includes(rovingKey) ? rovingKey : activeKey && navKeys.includes(activeKey) ? activeKey : navKeys[0];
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
      onFocus={(e) => { editDone.current = false; e.currentTarget.select(); }}
      onBlur={() => { if (!editDone.current) finishFolder(true); }}
      onKeyDown={(e) => {
        const enter = e.key === 'Enter' && !composing(e.nativeEvent);
        if (enter || (e.key === 'Escape' && !composing(e.nativeEvent))) { editDone.current = true; finishFolder(enter); }
      }}
      className="h-7 min-w-0 flex-1 rounded-[4px] border border-border bg-transparent px-2 text-[13px] text-text placeholder:text-text-3"
    />
  );

  // The Working card sits in the one column, just above Settings. On the icon rail it is one button with the count that opens the first working chat.
  const workingCard = (
    <div role="group" aria-label="Chats working" className="aw-working-tray aw-attention relative p-1.5">
                  <div className="flex items-center gap-2 px-2 py-1 pr-9 text-[12px] text-text-2">
                    <span>Working</span>
                    <span role="img" aria-label={`${working.length} chat${working.length === 1 ? '' : 's'} working`} className="absolute right-1.5 top-1.5 grid h-4 min-w-4 place-items-center rounded-full border border-[var(--border)] bg-[var(--hover)] px-[3px] text-[length:var(--fs-floor)] font-semibold leading-none tabular-nums text-[var(--text)]">{working.length}</span>
                  </div>
                  {working.map((r) => {
                    const step = trayStep(r.tool, sessionsByKey.get(r.key));
                    return (
                    <button
                      key={r.key}
                      type="button"
                      title={step ? `${r.title}
    ${step}` : r.title}
                      aria-current={r.key === activeKey && !p.home ? 'true' : undefined}
                      onClick={() => p.onOpen(r.key)}
                      className={`flex w-full flex-col gap-0.5 rounded-[var(--radius-s)] px-2 py-1.5 text-left hover:bg-hover ${r.key === activeKey && !p.home ? 'bg-hover' : ''}`}
                    >
                      {/* Both lines end at a word or path boundary (wordCut); the two-line clamp only catches text wider than the tray. */}
                      {/* The step and model lines start where the title text starts (duck column w-3 + gap-3.5 = 1.625rem). */}
                      <span className="flex items-start gap-3.5"><span className="flex h-4 w-3 shrink-0 items-center justify-center"><WorkingDuck cwd={r.cwd} host={r.host} /></span><span className="line-clamp-2 min-w-0 break-words text-[length:var(--fs-row-title)] font-semibold leading-[1.15rem] text-text">{breakable(wordCut(r.title, 44))}</span></span>
                      <span className="mt-1.5 flex items-center gap-1 pl-[var(--icon-col)] text-[length:var(--fs-quiet)] leading-4 text-[color:var(--text-quiet)]">
                        <span className="flex h-4 w-3 shrink-0 items-center justify-center"><CanopyMark size={12} blooming className="cm-steady" /></span>
                        <span className="min-w-0 flex-1 truncate">{step || 'Thinking'}</span>
                      </span>
                      <span className="mt-1 flex items-center gap-1 pl-[var(--icon-col)] text-[length:var(--fs-quiet)] leading-4 text-[color:var(--text-quiet)]">
                        <span className="flex h-4 w-3 shrink-0 items-center justify-center"><ModelLogo model={r.model} /></span>
                        <span className="min-w-0 truncate">{modelLabel(r.model)}</span>
                        <span className="ml-auto shrink-0 whitespace-nowrap tabular-nums">{fmtElapsed(p.now - r.since)}</span>
                      </span>
                    </button>
                    );
                  })}
    </div>
  );

  const tile = (r: Row) => {
    const active = r.key === activeKey && !p.home;
    const isWorkingRow = heldKeys.has(r.key);
    const unread = !active && isUnread(seen, r.key, r.last, r.status);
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
            tabIndex={r.key === tabKey ? 0 : -1}
            data-selected={bulk.has(r.key) || undefined}
            draggable
            onDragStart={(e) => { e.dataTransfer.setData('text/canopy-chat', r.key); e.dataTransfer.effectAllowed = 'move'; }}
            aria-current={active ? 'true' : undefined}
            title={projectTip(r) ? `${r.title}
${projectTip(r)}` : r.title}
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
            <span className={`cn-dot${isWorkingRow ? ' is-busy' : ''}`} style={!isWorkingRow && (r.status === 'waiting' || r.status === 'stale') ? { background: statusColor(r.status) } : undefined} aria-hidden />
            <span className={`aw-chat-title${unread ? ' is-unread' : ''}`}>
              {bulk.has(r.key) && <span className="sr-only">Selected: </span>}
              {unread && <span className="aw-unread-dot" role="img" aria-label="New reply" />}{isWorkingRow ? <Shimmer>{r.title}</Shimmer> : r.title}
            </span>
            {(isWorkingRow || r.status === 'waiting' || r.status === 'stale') && <span className="sr-only">{statusLabel(isWorkingRow ? 'working' : r.status)}</span>}
            <MarkBadges chatKey={r.key} />
            <span className="aw-chat-time">{ago(r.last, p.now)}</span>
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
            folders={folders}
            folderId={folderOf[r.key]}
            onMove={(id) => moveChat(r.key, id)}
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
  const openSearch = () => { setSearchOpen(true); requestAnimationFrame(() => searchRef.current?.focus()); };
  const heights = useRef(new Map<string, number>()).current;
  const forced = new Set([tabKey, rovingKey, menuKey, renaming, deleteKey, tagging].filter((k): k is string => !!k));
  const flat = (rs: Row[]) => <WindowedRows rows={rs} forced={forced} heights={heights} render={tile} />;
  const online = (h: string) => { const reach = machineReachLabel(h, enginesData, rows); return reach !== 'Offline' && reach !== 'No data'; };

  return (
    <nav ref={navRef} aria-label="Canopy" inert={p.navOpen === false} onKeyDown={arrowNav(navRef)} className={`aw-nav flex h-full min-h-0 flex-col border-r border-border${navCompact ? ' is-compact' : ''}`}>
        <div className="aw-nav-head">
          {!navCompact && (
            <button type="button" aria-current={homeOn ? 'page' : undefined} aria-label="Canopy home" title="Home" onClick={p.onHome} className="aw-nav-home">
              <span className="flex items-center gap-2"><CanopyMark size={20} blooming={working.length > 0} className="cm-steady" /><span className="text-[length:var(--fs-title)] font-semibold text-text">Canopy</span></span>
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
            {!navCompact && <IconButton icon={Search} label="Search conversations" active={searchOpen || !!query} aria-expanded={searchOpen || !!query} onClick={() => (searchOpen || query ? (setQuery(''), setSearchOpen(false)) : openSearch())} />}
            {!navCompact && <IconButton icon={Plus} label="New chat" onClick={p.onNewChat} />}
            {p.onCollapseNav && <IconButton icon={PanelLeftClose} label={navCompact ? 'Hide menu' : 'Collapse menu'} onClick={p.onCollapseNav} />}
          </span>
          </>}
        </div>
        <div className={`flex flex-col gap-0.5 ${navCompact ? 'px-1' : 'px-3'}`}>
          <button type="button" data-nav onClick={p.onSearch} title="Search" className={`${navCls} text-text${navCompact ? ' aw-nav-icon' : ''}`}>
            <Search size={16} />
            {!navCompact && <>Search{p.searchKeys && <span className="ml-auto text-[length:var(--fs-meta)] text-text-3">{p.searchKeys}</span>}</>}
          </button>
          {navCompact && (
            <button type="button" data-nav aria-current={homeOn ? 'page' : undefined} aria-label="Canopy home" title="Home" onClick={p.onHome} className={`${navCls} ${homeOn ? 'bg-[var(--raised)] text-text' : 'text-text'} aw-nav-icon`}>
              <CanopyMark size={18} />
            </button>
          )}
          {!TEAM && <>
          {/* board lane */}
          <button type="button" data-nav aria-current={boardOn ? 'page' : undefined} title="Board" onClick={() => openBoard()} className={`${navCls} ${boardOn ? 'bg-[var(--raised)] text-text' : 'text-text'}${navCompact ? ' aw-nav-icon' : ''}`}>
            <KanbanSquare size={16} />
            {!navCompact && 'Board'}
          </button>
          <button type="button" data-nav aria-current={autoOn ? 'page' : undefined} title="Automations" onClick={openAutomations} className={`${navCls} ${autoOn ? 'bg-[var(--raised)] text-text' : 'text-text'}${navCompact ? ' aw-nav-icon' : ''}`}>
            <Workflow size={16} />
            {!navCompact && 'Automations'}
          </button>
          <button type="button" data-nav aria-current={breezeOn ? 'page' : undefined} title="Breeze" onClick={openBreeze} className={`${navCls} ${breezeOn ? 'bg-[var(--raised)] text-text' : 'text-text'}${navCompact ? ' aw-nav-icon' : ''}`}>
            <Wind size={16} />
            {!navCompact && 'Breeze'}
          </button>
          <button type="button" data-nav aria-current={forestOn ? 'page' : undefined} title="Forest" onClick={openForest} className={`${navCls} ${forestOn ? 'bg-[var(--raised)] text-text' : 'text-text'}${navCompact ? ' aw-nav-icon' : ''}`}>
            <Trees size={16} />
            {!navCompact && 'Forest'}
          </button>
          <button type="button" data-nav aria-current={infraOn ? 'page' : undefined} title="Infrastructure" onClick={openInfra} className={`${navCls} ${infraOn ? 'bg-[var(--raised)] text-text' : 'text-text'}${navCompact ? ' aw-nav-icon' : ''}`}>
            <Server size={16} />
            {!navCompact && <>Infrastructure<Count n={infraAttention.systems + infraAttention.graph} tone="var(--stale)" /></>}
          </button>
          </>}
          <button type="button" data-nav aria-current={homeOn ? 'page' : undefined} title="Chats" onClick={() => { setFilter('all'); p.onHome(); }} className={`${navCls} ${homeOn ? 'bg-[var(--raised)] text-text' : 'text-text'}${navCompact ? ' aw-nav-icon' : ''}`}>
            <MessagesSquare size={16} />
            {!navCompact && 'Chats'}
          </button>
          {TEAM ? me?.can.readAudit && (
            <button type="button" data-nav aria-current={auditOn ? 'page' : undefined} title="Audit" onClick={openAudit} className={`${navCls} ${auditOn ? 'bg-[var(--raised)] text-text' : 'text-text'}${navCompact ? ' aw-nav-icon' : ''}`}>
              <ShieldCheck size={16} />
              {!navCompact && 'Audit'}
            </button>
          ) : <>
          <button type="button" data-nav aria-current={inboxOn ? 'page' : undefined} title="Inbox" onClick={() => openInbox()} className={`${navCls} ${inboxOn ? 'bg-[var(--raised)] text-text' : 'text-text'}${navCompact ? ' aw-nav-icon' : ''}`}>
            <Inbox size={16} />
            {!navCompact && <>Inbox<Count n={waiting.length + inboxUnread} tone="var(--waiting)" /></>}
          </button>
          {toolConnectors.map((c) => (
            <button key={c.id} type="button" data-nav title={c.name} aria-label={c.name} data-testid={`rail-${c.id}`} onClick={() => window.dispatchEvent(new CustomEvent('canopy:open-settings', { detail: 'connections' }))} className={`${navCls} text-text${navCompact ? ' aw-nav-icon' : ''}`}>
              <ConnectorIcon id={c.id} icon={c.icon} size={16} />
              {!navCompact && c.name}
            </button>
          ))}
          </>}
        </div>

        <div
          className="aw-nav-scroll min-h-0 flex-1 overflow-y-auto"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); setDropTarget(null); moveChat(e.dataTransfer.getData('text/canopy-chat'), null); }}
        >
        {!TEAM && <CanopiesSection compact={navCompact} settingsOpen={p.settingsOpen} />}

        {ready && (
          <>
            {!TEAM && (<>
            <div className={`aw-nav-section relative mt-4 flex items-center justify-between pb-1 ${navCompact ? 'px-2' : 'px-5'}`}>
              {navCompact ? <span className="text-[length:var(--fs-floor)] uppercase tracking-wider text-text-2" title={machinesLegend}>{heading || 'Projects'}</span> : <FoldTitle open={projectsOpen} onToggle={toggleProjects} label={heading || 'Projects'} title={machinesLegend} />}
              {!navCompact && (
                <span className="aw-nav-section-actions">
                  {unreadShown && <IconButton icon={CheckCheck} label="Mark all as read" onClick={() => markAllSeen(Object.fromEntries(shown.map((r) => [r.key, r.last])))} />}
                  {!(searchOpen || query) && <ChatFilterMenu value={chatFilter} onChange={setChatFilter} tags={tagChoices} />}
                  <IconButton icon={FolderPlus} label="New folder" onClick={() => { setDraft(''); setFolderEdit('new'); }} />
                  {filter !== 'all' && <IconButton icon={MessagesSquare} label="All chats" onClick={() => setFilter('all')} />}
                  <IconButton icon={Plus} label="New project" aria-expanded={newProject} aria-haspopup="dialog" onClick={() => (serverProjects.available ? setNewProject((o) => !o) : (setDraft(''), setAdding(true)))} />
                </span>
              )}
              {newProject && !navCompact && <NewProject onClose={() => setNewProject(false)} onCreated={(sp) => setFilter(sp.id)} />}
            </div>
            {navCompact && serverProjects.available && (
              <div ref={railNewRef} className="flex justify-center py-1">
                <IconButton icon={Plus} label="New project" aria-expanded={newProject} aria-haspopup="dialog" onClick={() => setNewProject((o) => !o)} />
                {newProject && <BodyPortal><NewProject anchor={() => railNewRef.current} onClose={closeRailNew} onCreated={(sp) => setFilter(sp.id)} /></BodyPortal>}
              </div>
            )}
            </>)}
            {(navCompact || projectsOpen || TEAM || !!query) && <div className={navCompact ? 'px-1' : 'px-3'}>
              {!navCompact && (searchOpen || !!query) && (
                <div className="mb-1 flex min-w-0 items-center gap-1">
                  <label className="aw-list-search flex h-8 min-w-0 flex-1 items-center gap-2 rounded-[var(--radius-s)] border border-border bg-[var(--raised)] px-2 text-text-3 transition-[border-color] focus-within:border-border-strong">
                    <Search size={14} aria-hidden />
                    <input
                      ref={searchRef}
                      type="search"
                      aria-label="Search conversations"
                      placeholder="Search conversations"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          // Clearing the search is all this Escape does; a chat selection stays.
                          e.preventDefault();
                          e.stopPropagation();
                          if (query) setQuery(''); else setSearchOpen(false);
                        }
                      }}
                      className="min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none placeholder:text-text-3"
                    />
                  </label>
                  <ChatFilterMenu value={chatFilter} onChange={setChatFilter} tags={tagChoices} />
                </div>
              )}
              {navCompact && machineProjects.map((x) => {
                const mine = rows.filter((r) => inClosestProject(r, x, machineProjects));
                const busy = mine.filter((r) => workingKeys.has(r.key)).length;
                return <ProjectRow key={x.id} project={x.sp!} selected={filter === x.id} compact folded={p.navOpen === false} online={online(x.host!)} editor={serverProjects.editor}
                  fallbackColor={hostColor(x.host!)} count={mine.length} busy={busy} className={navCls} onSelect={() => setFilter(x.id)} />;
              })}
              {!navCompact && (
                <>
                  {ready && shown.length === 0 && (
                    <div className="flex flex-col items-start gap-2 px-3 py-4 text-[13px] text-text-2">
                      <p className="m-0">{filter === 'archived' ? 'No archived chats.' : filter === STARRED_FILTER && !query ? 'No starred chats. Star one from its menu.' : query ? 'No chats match.' : 'No chats here yet.'}</p>
                      {query ? <button type="button" className="nk-btn nk-btn-ghost" onClick={() => setQuery('')}>Clear search</button>
                        : filter !== 'archived' && filter !== STARRED_FILTER && <button type="button" className="nk-btn nk-btn-ghost" onClick={p.onNewChat}>New chat</button>}
                    </div>
                  )}
                  {pinnedRows.length > 0 && <div className="aw-tree-label">Pinned</div>}
                  {flat(pinnedRows)}
                  {grouped && folders.map((f) => {
                    const inside = insideOf(f);
                    const busy = inside.some((r) => r.status === 'working');
                    return (
                      <div
                        key={f.id}
                        className={`rounded-[var(--radius-m)] ${dropTarget === f.id ? 'bg-hover shadow-[inset_0_0_0_1px_var(--accent-text)]' : ''}`}
                        onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); setDropTarget(f.id); }}
                        onDragLeave={() => setDropTarget((t) => (t === f.id ? null : t))}
                        onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setDropTarget(null); moveChat(e.dataTransfer.getData('text/canopy-chat'), f.id); }}
                      >
                        <div className="group relative" onContextMenu={(e) => { e.preventDefault(); setFolderMenu(f.id); }}>
                          {folderEdit === f.id ? (
                            <div className={navCls}>{folderInput(f)}</div>
                          ) : (
                            <button type="button" data-nav aria-expanded={f.open} onClick={() => setFolders((fs) => fs.map((x) => (x.id === f.id ? { ...x, open: !x.open } : x)))} className={`${navCls} text-text`}>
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
                              className="aw-tree overflow-hidden"
                            >
                              {inside.length ? flat(inside) : <p className="aw-tree-empty">Drag a chat here</p>}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })}
                  {folderEdit === 'new' && <div className={navCls}>{folderInput()}</div>}
                  {groups.map(({ x, rs, open }) => {
                    const mine = rows.filter((r) => inClosestProject(r, x, allProjects));
                    const busy = mine.filter((r) => workingKeys.has(r.key)).length;
                    const sel = filter === x.id;
                    return (
                      <div key={x.id}>
                        {x.sp ? (
                          <ProjectRow
                            project={x.sp}
                            selected={sel}
                            compact={false}
                            folded={p.navOpen === false}
                            online={online(x.host!)}
                            editor={serverProjects.editor}
                            fallbackColor={hostColor(x.host!)}
                            count={mine.length}
                            busy={busy}
                            className={navCls}
                            expanded={open}
                            onToggle={() => toggleProject(x.id)}
                            onSelect={() => { setFilter(x.id); if (collapsed[x.id]) toggleProject(x.id); const f = localFolder(x); if (f) openProjectPage(f); }}
                          />
                        ) : (
                          <div className="group relative" onContextMenu={(e) => { e.preventDefault(); setProjectMenu(x.id); }}>
                            {renamingProject === x.id ? (
                              <div className={navCls}>{projectInput}</div>
                            ) : (
                              <button type="button" data-nav aria-pressed={sel} aria-expanded={open} title={x.name} onClick={() => { setFilter(x.id); if (collapsed[x.id]) toggleProject(x.id); }} className={`${navCls} aw-proj-btn has-chev text-text${sel ? ' bg-[var(--raised)]' : ''}`}>
                                <DuckArt className="duck-icon" color={DUCK_YELLOW} waddle={busy > 0} />
                                <span className="min-w-0 flex-1 truncate">{busy > 0 ? <Shimmer text={x.name}>{x.name}</Shimmer> : x.name}</span>
                                <Count n={mine.length} />
                              </button>
                            )}
                            {renamingProject !== x.id && newestCwd(mine) && <IconButton icon={Plus} label={`New chat in ${x.name}`} className="aw-proj-new" onClick={() => window.dispatchEvent(new CustomEvent('canopy:new-chat', { detail: { cwd: newestCwd(mine) } }))} />}
                            {renamingProject !== x.id && <IconButton icon={ChevronRight} label={open ? `Collapse ${x.name}` : `Expand ${x.name}`} className="aw-proj-chev" aria-expanded={open} onClick={() => toggleProject(x.id)} />}
                            {projectMenu === x.id && (
                              <ProjectMenu
                                project={x}
                                onClose={() => setProjectMenu(null)}
                                onRename={() => { setDraft(x.name); setRenamingProject(x.id); }}
                                onRemove={() => { setProjects((ps) => ps.filter((y) => y.id !== x.id)); if (sel) setFilter('all'); }}
                              />
                            )}
                          </div>
                        )}
                        {open && (() => {
                          const folder = localFolder(x);
                          const autos = autosOf(x);
                          const onAutos = !!folder && autoTab[x.id];
                          return (
                            <div className="aw-tree">
                              {folder && (
                                <Segmented label={`${x.name} view`} className="aw-tree-seg" value={onAutos ? 'autos' : 'chats'}
                                  options={[{ value: 'chats', label: `Chats ${rs.length}` }, { value: 'autos', label: `Automations ${autos.length}` }]}
                                  onChange={(v) => setAutoTab((t) => ({ ...t, [x.id]: v === 'autos' }))} />
                              )}
                              {onAutos ? <ProjectAutomations automations={autos} folder={folder} onOpenChat={(k) => p.onOpen(k)} />
                                : rs.length ? flat(rs) : <p className="aw-tree-empty">No chats yet.</p>}
                            </div>
                          );
                        })()}
                      </div>
                    );
                  })}
                  {adding && <div className={navCls}>{projectInput}</div>}
                </>
              )}
            </div>}
            {!navCompact && orphanRows.length > 0 && (
              <>
                <div className="aw-nav-section relative mt-4 flex items-center justify-between px-5 pb-1">
                  <FoldTitle open={chatsOpen} onToggle={toggleChats} label="Chats" />
                </div>
                {(chatsOpen || !!query) && <div className="aw-flat px-3">{flat(orphanRows)}</div>}
              </>
            )}
          </>
        )}
        </div>

        <BulkBar keys={bulk.selected} lastOf={(k) => all.find((r) => r.key === k)?.last ?? Date.now()} onClear={bulk.clear}
          onArchive={(keys) => {
            const hit = all.filter((r) => keys.includes(r.key));
            for (const r of hit) setArchived(r, true, true);
            notify(hit.length === 1 ? 'Chat archived' : `${hit.length} chats archived`, () => { for (const r of hit) setArchived(r, false, true); });
          }} />
        {toast && <Toast toast={toast} onClose={() => setToast((t) => (t?.id === toast.id ? null : t))} />}
        {!navCompact && <AttentionBubble chats={rows.filter((r) => r.status === 'waiting')} onOpen={p.onOpen} now={p.now} />}
        {!navCompact && working.length > 0 && <div className="aw-working-nav shrink-0 px-2 pb-2">{workingCard}</div>}
        {navCompact && working.length > 0 && (
          <button type="button" title={`${working.length} chat${working.length === 1 ? '' : 's'} working`} aria-label={`${working.length} chat${working.length === 1 ? '' : 's'} working. Open the first`} onClick={() => p.onOpen(working[0].key)}
            className="aw-attention relative mx-1 mb-2 flex h-9 shrink-0 items-center justify-center rounded-[var(--radius-s)] hover:bg-hover">
            <CanopyMark size={16} blooming className="cm-steady" />
            <span aria-hidden className="absolute right-0.5 top-0.5 grid h-4 min-w-4 place-items-center rounded-full border border-[var(--border)] bg-[var(--hover)] px-1 text-[length:var(--fs-floor)] font-semibold leading-none tabular-nums text-[var(--text)]">{working.length}</span>
          </button>
        )}
        <div className={`mt-auto flex items-center justify-between border-t border-border py-2 ${navCompact ? 'flex-col gap-1 px-1' : 'gap-2 px-3'}`}>
          {TEAM ? <>
            {!navCompact && <span className="min-w-0 px-2 leading-tight">
              <span className="block truncate text-[length:var(--fs-body)] text-text">{me?.name || me?.email || ''}</span>
              <span className="block text-[length:var(--fs-meta)] capitalize text-text-2">{me?.role ?? ''}</span>
            </span>}
            <IconButton icon={LogOut} label="Sign out" onClick={() => void signOut()} />
          </> : <>
          <button type="button" title="Settings" onClick={p.onSettings} className={`flex h-8 items-center gap-2 rounded-[var(--radius-s)] px-2 text-[13px] text-text hover:bg-hover${navCompact ? ' w-full justify-center' : ''}`}>
            <Settings size={16} />
            {!navCompact && 'Settings'}
          </button>
          {!navCompact && p.footer}
          </>}
        </div>
    </nav>
  );
}
