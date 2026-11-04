import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Archive, CheckCheck, ChevronRight, PanelLeftClose, PanelLeftOpen, Folder, FolderPlus, Hand, Inbox, KanbanSquare, MessagesSquare, MoreHorizontal, Pin, Plus, Search, Settings, Workflow } from 'lucide-react';
import { IconButton } from './ui';
import { leafFade, leafSpring, leafStagger } from './ui/motion';
import { CanopyMark } from './CanopyMark';
import { trayStep } from './workingTray';
import { Shimmer } from './ui/Shimmer';
import type { State } from './shared';
import { fmtElapsed } from './sessions';
import { archiveSession, deleteChatForever, HandoffError, liveKey, renameSession, sessionHandoff, unarchiveSession } from './api';
import { useListSettled, useLiveSessions, useTitles } from './useSession';
import { dashboardActivity, holdWorking, statusWorking } from './numbers';
import { DUCK_YELLOW, DuckArt, WorkingDuck } from './mascot/Duck';
import { useEngines } from './ModelPicker';
import { engineOf } from './models';
import { useConnectors } from './connectors/api';
import { ConnectorIcon } from './connectors/ConnectorIcon';
import { ConnectorInbox, InboxBar, useConnectorInbox } from './connectors/ConnectorInbox';
import { openBoard, useBoardRoute } from './board/route'; // board lane
import { openWorkItems, useWorkItemsRoute } from './connectors/route';
import { openAutomations, useAutomationsRoute } from './automationsRoute';
import { hostColor, hostLabel, hostNames, localHost } from './machines';
import { useMachines } from './useMachines';
import { useProjects } from './projects/projects';
import { ArchivedProjects, ProjectIcon, ProjectRow } from './projects/ProjectRow';
import { NewProject } from './projects/NewProject';
import { MarkBadges, MarksNav, TagEditor } from './qol/MarkUI';
import { markFilter, moveMark, setMark, STARRED_FILTER, TAG_FILTER, useChatMarks } from './qol/chatMarks';
import { BulkBar, useChatSelection } from './qol/BulkBar';
import { asAge, filterByAge, filterByQuery } from './listFilter';
import { Toast, type ToastMessage } from './Toast';
import { AttentionBubble } from './AttentionBubble';
import { byLast } from './chatOrder';
import { WINDOW_MIN, windowRows } from './chatWindow';
import { ChatFilterMenu, NO_FILTER, type ChatFilter } from './ChatFilterMenu';
import { isUnread, MARK_ALL_EVENT, markAllSeen, moveSeen, useSeen } from './qol/unread';
import { AGE_KEY, ago, ARCHIVED_KEY, baseName, breakable, CHAT_FILTER_KEY, DELETED_KEY, FILTER_KEY, FOLDER_OF_KEY, FOLDERS_KEY, inProject, loadProjects, machineReachLabel, ModelLogo, type Project, PROJECTS_KEY, readJson, type Row, statusColor, wordCut, isListed, workingChats, mergeLive, modelLabel, projectChoices, projectTip } from './sidebarRows';
import { navCls, type ChatFolder, DeleteConfirm, HandoffConfirm, Menu, ProjectMenu, arrowNav, Count } from './sidebarMenus';
export { isListed, workingChats, mergeLive, modelLabel } from './sidebarRows';
export { NewSession as NewSessionDialog } from './NewSession';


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
  const inboxItems = useConnectorInbox();
  const [inboxSource, setInboxSource] = useState<string | null>(null);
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
  const picked = filter === 'archived' ? archived : filter === 'inbox' ? (inboxSource ? [] : waiting) : project ? base.filter((r) => inProject(r, project)) : markFilter(filter, base, marks) ?? base;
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
  const toolConnectors = (useConnectors().list ?? []).filter((c) => c.group !== 'Models' && c.id !== 'github' && c.status.signedIn);
  const boardOpen = useBoardRoute().open; // board lane
  const autoOn = useAutomationsRoute() && !boardOpen && !p.settingsOpen;
  // One menu item lights at a time: an open page (Settings, Board) wins over the list filter, which wins over Home.
  const boardOn = boardOpen && !p.settingsOpen;
  const workItemsRoute = useWorkItemsRoute();
  const workItems = boardOpen || p.settingsOpen ? null : workItemsRoute;
  const navFilter = boardOpen || workItems || p.settingsOpen ? '' : filter;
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
                    <span role="img" aria-label={`${working.length} chat${working.length === 1 ? '' : 's'} working`} className="absolute right-1.5 top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-[var(--accent-fill)] px-[3px] text-[length:var(--fs-floor)] font-semibold leading-none tabular-nums text-[var(--on-accent)]">{working.length}</span>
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
            title={projectTip(r) ? `${r.title}
${projectTip(r)}` : r.title}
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
            <span className={`line-clamp-2 break-words text-[length:var(--fs-title)] leading-snug ${unread ? 'font-semibold' : 'font-medium'} text-[color:var(--text-primary)]`}>
              {bulk.has(r.key) && <span className="sr-only">Selected: </span>}
              {unread && <span className="aw-unread-dot" role="img" aria-label="New reply" />}{r.title}
            </span>
            <MarkBadges chatKey={r.key} />
            <span className={`flex min-w-0 items-center gap-1.5 text-[12px] ${meta}`}>
              {isWorkingRow ? <span data-row-mark="working" title={modelLabel(r.model)} className="flex size-3 shrink-0 items-center justify-center"><ModelLogo model={r.model} /></span> : <span title={modelLabel(r.model)} className="flex shrink-0"><ModelLogo model={r.model} /></span>}
              <WorkingDuck cwd={r.cwd} host={r.host} waddle={false} />
              {/* The branch wraps out of the one visible line when it does not fit, so no name is cut mid-word. */}
              <span className="flex h-[1lh] min-w-0 flex-1 flex-wrap items-center overflow-hidden" title={showHost ? `${pathLabel} on ${hostLabel(r.host)}` : pathLabel}>
                {r.project !== 'Unsorted' && <span className="min-w-0 max-w-full truncate">{r.project}</span>}
                {r.branch && <span className="shrink-0 whitespace-nowrap">/{r.branch}</span>}
              </span>
              {isWorkingRow ? (
                <span className="flex shrink-0 items-center gap-1 text-[12px]" style={{ color: 'var(--accent-text)' }}>
                  <Shimmer>Working</Shimmer>
                  <CanopyMark size={12} blooming className="cm-steady" />
                </span>
              ) : r.status === 'waiting' ? (
                <span className="flex shrink-0 items-center gap-1 text-[12px]" style={{ color: 'var(--waiting)' }}>
                  <Hand size={12} aria-hidden />
                  Waiting
                </span>
              ) : r.status === 'stale' ? (
                <span className="flex shrink-0 items-center gap-1.5 text-[12px] text-text-3">
                  <span className="aw-nav-machine-dot" style={{ background: statusColor(r.status) }} aria-hidden />
                  Stale
                </span>
              ) : null}
              <span className="ml-auto shrink-0 tabular-nums group-hover:invisible group-focus-within:invisible">{ago(r.last, p.now)}</span>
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
          {/* board lane */}
          <button type="button" data-nav aria-current={boardOn ? 'page' : undefined} title="Board" onClick={() => openBoard()} className={`${navCls} ${boardOn ? 'bg-[var(--raised)] text-text' : 'text-text'}${navCompact ? ' aw-nav-icon' : ''}`}>
            <KanbanSquare size={16} />
            {!navCompact && 'Board'}
          </button>
          <button type="button" data-nav aria-current={autoOn ? 'page' : undefined} title="Automations" onClick={openAutomations} className={`${navCls} ${autoOn ? 'bg-[var(--raised)] text-text' : 'text-text'}${navCompact ? ' aw-nav-icon' : ''}`}>
            <Workflow size={16} />
            {!navCompact && 'Automations'}
          </button>
          <button type="button" data-nav aria-pressed={navFilter === 'inbox'} title="Inbox" onClick={() => setFilter('inbox')} className={`${navCls} ${navFilter === 'inbox' ? 'bg-[var(--raised)] text-text' : 'text-text'}${navCompact ? ' aw-nav-icon' : ''}`}>
            <Inbox size={16} />
            {!navCompact && <>Inbox<Count n={waiting.length + inboxItems.length} tone="var(--waiting)" /></>}
          </button>
          <button type="button" data-nav aria-pressed={navFilter === 'archived'} title="Archived" onClick={() => setFilter('archived')} className={`${navCls} ${navFilter === 'archived' ? 'bg-[var(--raised)] text-text' : 'text-text'}${navCompact ? ' aw-nav-icon' : ''}`}>
            <Archive size={16} />
            {!navCompact && <>Archived<Count n={archived.length} /></>}
          </button>
          {toolConnectors.map((c) => (
            <button key={c.id} type="button" data-nav title={c.name} aria-label={c.name} data-testid={`rail-${c.id}`} aria-current={workItems === c.id ? 'page' : undefined} onClick={c.id === 'linear' ? () => openWorkItems('linear') : () => window.dispatchEvent(new CustomEvent('canopy:open-settings', { detail: 'connections' }))} className={`${navCls} ${workItems === c.id ? 'bg-[var(--raised)] text-text' : 'text-text'}${navCompact ? ' aw-nav-icon' : ''}`}>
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
                        <DuckArt className="duck-icon" color={DUCK_YELLOW} waddle={busy > 0} />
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
          <h2 className={`text-[15px] font-semibold text-text${project?.sp ? ' flex items-center gap-2' : ' truncate'}`}>{project?.sp && <ProjectIcon project={project.sp} />}<span className="truncate">{heading}</span></h2>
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
          {filter === 'inbox' && <><InboxBar items={inboxItems} source={inboxSource} onSource={setInboxSource} />
            <ConnectorInbox items={inboxSource ? inboxItems.filter((i) => i.source === inboxSource) : inboxItems} now={p.now} /></>}
          {ready && shown.length === 0 && !(filter === 'inbox' && inboxItems.length) && (
            <div className="flex flex-col items-start gap-2 px-3 py-6 text-[13px] text-text-2">
              <p className="m-0">{filter === 'archived' ? 'No archived chats.' : filter === 'inbox' ? 'Nothing is waiting on you.' : filter === STARRED_FILTER && !query ? 'No starred chats. Star one from its menu.' : query ? 'No chats match.' : 'No chats here yet.'}</p>
              {query ? <button type="button" className="nk-btn nk-btn-ghost" onClick={() => setQuery('')}>Clear search</button>
                : filter !== 'archived' && filter !== 'inbox' && filter !== STARRED_FILTER && <button type="button" className="nk-btn nk-btn-ghost" onClick={p.onNewChat}>New chat</button>}
            </div>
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
