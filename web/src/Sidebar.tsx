import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { GitBranch, Hand, Home, Inbox, Monitor, MoreHorizontal, Plus, Search, Settings } from 'lucide-react';
import { IconButton } from './ui';
import { leafIn, leafStagger } from './ui/motion';
import { CanopyMark, CanopyWordmark } from './CanopyMark';
import type { State } from './shared';
import type { CurrentTool, SessionStatus } from '../../shared/types';
import { cleanTitle, fmtElapsed } from './sessions';
import { archiveSession, deleteSession, liveKey, renameSession } from './api';
import type { LiveSessionInfo, LiveStatus } from './api';
import { useLiveSessions } from './useSession';

export { NewSession as NewSessionDialog } from './NewSession';

interface Row {
  key: string; title: string; host: string; project: string; cwd: string;
  model: string | null; branch: string | null; tool: CurrentTool | null;
  status: SessionStatus; last: number; since: number; live?: LiveSessionInfo;
}

const LIVE_STATUS: Record<LiveStatus, SessionStatus> = {
  starting: 'working', working: 'working', waiting: 'waiting', idle: 'idle', ended: 'ended', error: 'ended',
};
const baseName = (cwd: string) => cwd.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || cwd || 'Unknown project';
const dayStart = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
const DAY = 86400000;

export function mergeLive(state: State, lives: LiveSessionInfo[]): Row[] {
  const rows = new Map<string, Row>();
  const byClaudeId = new Map<string, string>();
  for (const s of Object.values(state.sessions)) {
    const last = Date.parse(s.last_seen);
    rows.set(s.key, {
      key: s.key, title: cleanTitle(s.ask), host: s.host, project: s.project ?? 'Unknown project', cwd: s.cwd ?? '',
      model: s.model, branch: s.git_branch ?? null, tool: s.current_tool, status: s.status, last,
      since: Date.parse(s.ask_at ?? s.started) || last,
    });
    if (s.session_id) byClaudeId.set(s.session_id, s.key);
  }
  for (const live of lives) {
    if (live.archived) continue;
    const hookKey = live.claudeSessionId ? byClaudeId.get(live.claudeSessionId) : undefined;
    const hook = hookKey ? rows.get(hookKey) : undefined;
    const key = hook?.key ?? liveKey(live.id);
    rows.set(key, {
      key,
      title: live.title || hook?.title || 'New session',
      host: live.host,
      project: hook?.project ?? baseName(live.cwd),
      cwd: live.cwd,
      model: live.model ?? hook?.model ?? null,
      branch: hook?.branch ?? null,
      tool: hook?.tool ?? null,
      status: LIVE_STATUS[live.status],
      last: Math.max(Date.parse(live.updated), hook?.last ?? 0),
      since: hook?.since ?? Date.parse(live.updated),
      live,
    });
  }
  return [...rows.values()].sort((a, b) => b.last - a.last);
}

function ago(last: number, now: number): string {
  const s = Math.max(0, now - last) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (dayStart(last) === dayStart(now) || s < DAY / 1000) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  if (dayStart(last) === dayStart(now) - DAY) return 'Yesterday';
  return new Date(last).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** "claude-opus-5-5[1m]" -> "Opus 5.5"; other vendors pass through. */
export function modelLabel(model: string | null): string {
  if (!model) return 'Claude';
  const m = model.replace(/^claude-/, '').replace(/\[.*\]$/, '');
  const hit = /^(opus|sonnet|haiku|fable)-(\d+)(?:-(\d+))?/i.exec(m);
  if (!hit) return m;
  return `${hit[1][0].toUpperCase()}${hit[1].slice(1).toLowerCase()} ${hit[2]}${hit[3] ? `.${hit[3]}` : ''}`;
}

function ModelLogo({ model }: { model: string | null }) {
  const claude = !model || /claude|opus|sonnet|haiku|fable/i.test(model);
  if (!claude) return <span className="size-3 shrink-0 rounded-full border border-[var(--text-3)]" aria-hidden />;
  const rays = [0, 45, 90, 135, 180, 225, 270, 315];
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden className="shrink-0">
      {rays.map((r, i) => (
        <rect key={r} x="10.6" y={i % 2 ? 3.5 : 1.5} width="2.8" height={i % 2 ? 8.5 : 10.5} rx="1.4" fill="#d97757" transform={`rotate(${r} 12 12)`} />
      ))}
    </svg>
  );
}

interface Project { id: string; name: string; host?: string; match?: string }
const DEFAULT_PROJECTS: Project[] = [
  { id: 'MAIN-PC', name: 'Main-PC', host: 'MAIN-PC' },
  { id: 'STREAM-PC', name: 'Stream-PC', host: 'STREAM-PC' },
];
const PROJECTS_KEY = 'canopy.projects';
const FILTER_KEY = 'canopy.filter';
const loadProjects = (): Project[] => {
  try { return JSON.parse(localStorage.getItem(PROJECTS_KEY) ?? '') as Project[]; } catch { return DEFAULT_PROJECTS; }
};
const inProject = (r: Row, p: Project) =>
  p.host ? r.host === p.host : `${r.project} ${r.cwd}`.toLowerCase().includes((p.match ?? p.name).toLowerCase());

const itemCls = 'flex h-7 w-full items-center rounded-[4px] px-2 text-left text-[13px] text-text-2 hover:bg-hover hover:text-text';
const navCls = 'flex h-8 w-full items-center gap-2 rounded-[var(--radius-s)] px-2 text-left text-[13px] hover:bg-hover';
const hostColor = (h: string) => (h === 'STREAM-PC' ? 'var(--stream)' : 'var(--main)');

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

function Menu(p: { live: LiveSessionInfo; onClose: (refocus?: boolean) => void; onRename: () => void; refresh: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [confirm, setConfirm] = useState(false);
  useOutside(ref, () => p.onClose(false));
  const run = (fn: () => Promise<void>) => {
    p.onClose(false);
    fn().catch((e) => console.error(e)).finally(p.refresh);
  };
  return (
    <div ref={ref} role="menu" aria-label="Chat actions" onKeyDown={menuKeys(ref, () => p.onClose())} className="glass absolute right-2 top-8 z-20 w-36 rounded-[8px] p-1">
      <button type="button" role="menuitem" className={itemCls} onClick={() => { p.onClose(false); p.onRename(); }}>Rename</button>
      <button type="button" role="menuitem" className={itemCls} onClick={() => run(() => archiveSession(p.live.id))}>Archive</button>
      <button
        type="button"
        role="menuitem"
        className={itemCls}
        style={confirm ? { color: 'var(--stale)' } : undefined}
        onClick={() => (confirm ? run(() => deleteSession(p.live.id)) : setConfirm(true))}
      >
        {confirm ? 'Confirm delete' : 'Delete'}
      </button>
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
  now: number;
  activeKey: string | null;
  home: boolean;
  searchKeys?: string;
  onHome: () => void;
  onOpen: (key: string) => void;
  onNewChat: () => void;
  onSearch: () => void;
  onSettings: () => void;
  footer?: ReactNode;
}) {
  const { sessions: lives, refresh } = useLiveSessions();
  const reduce = useReducedMotion();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState(() => localStorage.getItem(FILTER_KEY) ?? 'all');
  const [projects, setProjects] = useState<Project[]>(loadProjects);
  const [adding, setAdding] = useState(false);
  const [projectMenu, setProjectMenu] = useState<string | null>(null);
  const [renamingProject, setRenamingProject] = useState<string | null>(null);
  const [menuKey, setMenuKey] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const navRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLElement>(null);

  useEffect(() => { localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects)); }, [projects]);
  useEffect(() => { localStorage.setItem(FILTER_KEY, filter); }, [filter]);

  const rows = useMemo(() => mergeLive(p.state, lives), [p.state, lives]);
  const working = rows.filter((r) => r.status === 'working');
  const waiting = rows.filter((r) => r.status === 'waiting');
  const project = projects.find((x) => x.id === filter);
  const scoped = filter === 'inbox' ? waiting : project ? rows.filter((r) => inProject(r, project)) : rows;
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? scoped.filter((r) => `${r.title} ${r.host} ${r.project} ${r.branch ?? ''}`.toLowerCase().includes(q)) : scoped;
  }, [scoped, query]);
  const heading = filter === 'inbox' ? 'Inbox' : project?.name ?? 'All chats';

  const rowVariants = reduce ? { hidden: { opacity: 0 }, shown: { opacity: 1 }, exit: { opacity: 0 } } : leafIn;

  const closeMenu = (refocus = true) => {
    const key = menuKey;
    setMenuKey(null);
    if (refocus && key) requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-more="${CSS.escape(key)}"]`)?.focus());
  };
  const finishRename = (r: Row, save: boolean) => {
    setRenaming(null);
    const t = draft.trim();
    if (save && r.live && t && t !== r.title) renameSession(r.live.id, t).catch((e) => console.error(e)).finally(refresh);
  };
  const finishProject = (save: boolean) => {
    const name = draft.trim();
    if (save && name) {
      if (adding) {
        const id = `p-${Date.now()}`;
        setProjects((ps) => [...ps, { id, name, match: name }]);
        setFilter(id);
      } else if (renamingProject) {
        setProjects((ps) => ps.map((x) => (x.id === renamingProject ? { ...x, name } : x)));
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

  return (
    <>
      <nav ref={navRef} aria-label="Canopy" onKeyDown={arrowNav(navRef)} className="aw-nav flex h-full min-h-0 flex-col border-r border-border bg-[var(--bg)]">
        <div className="p-4 pb-3"><CanopyWordmark blooming={working.length > 0} /></div>
        <div className="flex flex-col gap-0.5 px-3">
          <button type="button" data-nav onClick={p.onSearch} className={`${navCls} text-text-2`}>
            <Search size={16} />
            Search
            {p.searchKeys && <span className="ml-auto text-[11px] text-text-3">{p.searchKeys}</span>}
          </button>
          <button type="button" data-nav aria-current={p.home ? 'page' : undefined} onClick={p.onHome} className={`${navCls} ${p.home ? 'bg-[var(--raised)] text-text' : 'text-text-2'}`}>
            <Home size={16} />
            Home
          </button>
          <button type="button" data-nav aria-pressed={filter === 'inbox'} onClick={() => setFilter('inbox')} className={`${navCls} ${filter === 'inbox' ? 'bg-[var(--raised)] text-text' : 'text-text-2'}`}>
            <Inbox size={16} />
            Inbox
            <Count n={waiting.length} tone="var(--waiting)" />
          </button>
        </div>

        <div className="mt-4 flex items-center justify-between px-5 pb-1">
          <span className="text-[11px] font-medium text-text-3">Projects</span>
          <IconButton icon={Plus} label="Add project" onClick={() => { setDraft(''); setAdding(true); }} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3">
          <button type="button" data-nav aria-pressed={filter === 'all'} onClick={() => setFilter('all')} className={`${navCls} ${filter === 'all' ? 'bg-[var(--raised)] text-text' : 'text-text-2'}`}>
            <CanopyMark size={16} />
            All chats
            <Count n={rows.length} />
          </button>
          {projects.map((x) => {
            const mine = rows.filter((r) => inProject(r, x));
            const busy = mine.filter((r) => r.status === 'working').length;
            const sel = filter === x.id;
            return (
              <div key={x.id} className="group relative" onContextMenu={(e) => { e.preventDefault(); setProjectMenu(x.id); }}>
                {renamingProject === x.id ? (
                  <div className={navCls}>{projectInput}</div>
                ) : (
                  <button type="button" data-nav aria-pressed={sel} onClick={() => setFilter(x.id)} className={`${navCls} ${sel ? 'bg-[var(--raised)] text-text' : 'text-text-2'}`}>
                    {x.host ? <Monitor size={16} style={{ color: hostColor(x.host) }} /> : <CanopyMark size={16} blooming={busy > 0} />}
                    <span className="min-w-0 flex-1 truncate">{x.name}</span>
                    {busy > 0 && <span className="text-[12px] tabular-nums" style={{ color: 'var(--working)' }}>{busy} working</span>}
                    {!busy && <Count n={mine.length} />}
                  </button>
                )}
                {projectMenu === x.id && (
                  <ProjectMenu
                    project={x}
                    onClose={() => setProjectMenu(null)}
                    onRename={() => { setDraft(x.name); setRenamingProject(x.id); }}
                    onRemove={x.host ? undefined : () => { setProjects((ps) => ps.filter((y) => y.id !== x.id)); if (sel) setFilter('all'); }}
                  />
                )}
              </div>
            );
          })}
          {adding && <div className={navCls}>{projectInput}</div>}
        </div>

        <AnimatePresence initial={false}>
          {working.length > 0 && (
            <motion.section
              aria-label="Working"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              className="mx-3 mb-2 rounded-[var(--radius-m)] border border-border bg-[var(--raised)] p-1.5"
            >
              <div className="flex items-center gap-2 px-2 py-1 text-[12px] text-text-2">
                <span className="size-1.5 rounded-full" style={{ background: 'var(--working)', boxShadow: '0 0 8px var(--working-glow)' }} aria-hidden />
                Working
                <span className="ml-auto tabular-nums text-text-3">{working.length}</span>
              </div>
              {working.slice(0, 4).map((r) => (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => p.onOpen(r.key)}
                  className={`flex w-full flex-col gap-0.5 rounded-[var(--radius-s)] px-2 py-1.5 text-left hover:bg-hover ${r.key === p.activeKey && !p.home ? 'bg-hover' : ''}`}
                >
                  <span className="flex items-center gap-1.5 text-[13px] font-medium text-text">
                    <CanopyMark size={14} blooming />
                    <span className="min-w-0 flex-1 truncate">{r.title}</span>
                  </span>
                  {r.tool && <span className="truncate pl-5 font-mono text-[11px] text-text-3">{r.tool.summary || r.tool.name}</span>}
                  <span className="flex items-center gap-1.5 pl-5 text-[11px] text-text-3">
                    <span className="size-1.5 rounded-full" style={{ background: hostColor(r.host) }} aria-hidden />
                    {r.host === 'STREAM-PC' ? 'Stream-PC' : 'Main-PC'}
                    <span className="ml-auto tabular-nums">{fmtElapsed(p.now - r.since)}</span>
                  </span>
                </button>
              ))}
            </motion.section>
          )}
        </AnimatePresence>

        <div className="flex items-center justify-between border-t border-border px-3 py-2">
          <button type="button" onClick={p.onSettings} className="flex h-8 items-center gap-2 rounded-[var(--radius-s)] px-2 text-[13px] text-text-2 hover:bg-hover hover:text-text">
            <Settings size={16} />
            Settings
          </button>
          {p.footer}
        </div>
      </nav>

      <section ref={listRef} aria-label="Chats" onKeyDown={arrowNav(listRef)} className="aw-list flex h-full min-h-0 flex-col border-r border-border bg-[var(--bg)]">
        <div className="flex h-14 items-center justify-between px-4">
          <h2 className="truncate text-[15px] font-semibold text-text">{heading}</h2>
          <IconButton icon={Plus} label="New chat" onClick={p.onNewChat} />
        </div>
        <div className="px-3 pb-2">
          <label className="flex h-8 items-center gap-2 rounded-[var(--radius-s)] border border-border bg-[var(--raised)] px-2 text-text-3">
            <Search size={14} aria-hidden />
            <input
              type="search"
              aria-label="Search conversations"
              placeholder="Search conversations"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && query) {
                  e.preventDefault();
                  setQuery('');
                }
              }}
              className="min-w-0 flex-1 bg-transparent text-[13px] text-text outline-none placeholder:text-text-3"
            />
          </label>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {shown.length === 0 && (
            <p className="px-3 py-6 text-[13px] text-text-3">{filter === 'inbox' ? 'Nothing is waiting on you.' : query ? 'No chats match.' : 'No chats here yet.'}</p>
          )}
          <motion.div variants={leafStagger} initial="hidden" animate="shown" className="flex flex-col gap-1">
            <AnimatePresence initial={false}>
              {shown.map((r) => {
                const active = r.key === p.activeKey && !p.home;
                const isWorking = r.status === 'working';
                return (
                  <motion.div key={r.key} layout={!reduce} variants={rowVariants} initial="hidden" animate="shown" exit="exit" className="group relative"
                    onContextMenu={(e) => {
                      if (!r.live) return;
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
                        aria-current={active ? 'true' : undefined}
                        onClick={() => p.onOpen(r.key)}
                        className={`flex w-full flex-col gap-1.5 rounded-[var(--radius-m)] px-3 py-2.5 text-left transition-colors hover:bg-hover ${active ? 'bg-[var(--raised)] shadow-[inset_0_0_0_1px_var(--border)]' : ''}`}
                      >
                        <span className="flex items-center gap-1.5 text-[12px] text-text-3">
                          <ModelLogo model={r.model} />
                          <span className="truncate">{modelLabel(r.model)}</span>
                          <span className={`ml-auto flex shrink-0 items-center gap-1 tabular-nums ${r.live ? 'group-hover:invisible group-focus-within:invisible' : ''}`}>
                            {isWorking ? (
                              <span className="flex items-center gap-1" style={{ color: 'var(--accent-text)' }}>
                                <CanopyMark size={13} blooming />
                                Working
                              </span>
                            ) : r.status === 'waiting' ? (
                              <span className="flex items-center gap-1" style={{ color: 'var(--waiting)' }}>
                                <Hand size={13} aria-hidden />
                                Waiting on you
                              </span>
                            ) : (
                              ago(r.last, p.now)
                            )}
                          </span>
                        </span>
                        <span className={`line-clamp-2 text-[14px] font-semibold leading-snug ${active || isWorking ? 'text-text' : 'text-text-2'}`}>{r.title}</span>
                        <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-text-3">
                          <GitBranch size={12} aria-hidden className="shrink-0" />
                          <span className="truncate">{r.branch ? `${r.project}/${r.branch}` : r.project}</span>
                          <span className="ml-auto size-1.5 shrink-0 rounded-full" style={{ background: hostColor(r.host) }} title={r.host} aria-label={r.host} role="img" />
                        </span>
                      </button>
                    )}
                    {r.live && renaming !== r.key && (
                      <div className="absolute right-1.5 top-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
                        <IconButton
                          icon={MoreHorizontal}
                          label="Chat actions"
                          data-more={r.key}
                          aria-haspopup="menu"
                          aria-expanded={menuKey === r.key}
                          onClick={() => setMenuKey(menuKey === r.key ? null : r.key)}
                        />
                      </div>
                    )}
                    {r.live && menuKey === r.key && (
                      <Menu
                        live={r.live}
                        refresh={refresh}
                        onClose={closeMenu}
                        onRename={() => {
                          setDraft(r.title);
                          setRenaming(r.key);
                        }}
                      />
                    )}
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </motion.div>
        </div>
      </section>
    </>
  );
}
