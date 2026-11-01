import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Hand, Home, MoreHorizontal, Plus, Search, Settings } from 'lucide-react';
import { IconButton } from './ui';
import { breathe, leafIn, leafStagger } from './ui/motion';
import { CanopyWordmark } from './CanopyMark';
import type { State } from './shared';
import type { SessionStatus } from '../../shared/types';
import { cleanTitle } from './sessions';
import { archiveSession, deleteSession, liveKey, renameSession } from './api';
import type { LiveSessionInfo, LiveStatus } from './api';
import { useLiveSessions } from './useSession';

export { NewSession as NewSessionDialog } from './NewSession';

interface Row { key: string; title: string; host: string; project: string; status: SessionStatus; last: number; live?: LiveSessionInfo }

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
    rows.set(s.key, { key: s.key, title: cleanTitle(s.ask), host: s.host, project: s.project ?? 'Unknown project', status: s.status, last: Date.parse(s.last_seen) });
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
      status: LIVE_STATUS[live.status],
      last: Math.max(Date.parse(live.updated), hook?.last ?? 0),
      live,
    });
  }
  return [...rows.values()].sort((a, b) => b.last - a.last);
}

function ago(last: number, now: number): string {
  const s = Math.max(0, now - last) / 1000;
  if (dayStart(last) === dayStart(now)) return s < 60 ? 'now' : s < 3600 ? `${Math.floor(s / 60)}m` : `${Math.floor(s / 3600)}h`;
  if (dayStart(last) === dayStart(now) - DAY) return 'Yesterday';
  return new Date(last).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

const GROUPS = ['Today', 'Yesterday', 'Earlier'] as const;
const groupOf = (last: number, now: number) => {
  const d = dayStart(now) - dayStart(last);
  return d <= 0 ? 0 : d <= DAY ? 1 : 2;
};

const itemCls = 'flex h-7 w-full items-center rounded-[4px] px-2 text-left text-[13px] text-text-2 hover:bg-hover hover:text-text';
const navCls = 'flex h-8 w-full items-center gap-2 rounded-[var(--radius-s)] px-2 text-left text-[13px] hover:bg-hover';

function Menu(p: { live: LiveSessionInfo; onClose: (refocus?: boolean) => void; onRename: () => void; refresh: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    const down = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) p.onClose(false);
    };
    document.addEventListener('mousedown', down);
    return () => document.removeEventListener('mousedown', down);
  }, []);
  const run = (fn: () => Promise<void>) => {
    p.onClose(false);
    fn().catch((e) => console.error(e)).finally(p.refresh);
  };
  const onKey = (e: KeyboardEvent) => {
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') {
      e.stopPropagation();
      p.onClose();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
    }
  };
  return (
    <div ref={ref} role="menu" aria-label="Chat actions" onKeyDown={onKey} className="glass absolute right-1 top-8 z-20 w-36 rounded-[8px] p-1">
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

export function Sidebar(p: {
  state: State;
  now: number;
  activeKey: string | null;
  home: boolean;
  onHome: () => void;
  onOpen: (key: string) => void;
  onNewChat: () => void;
  onSettings: () => void;
  footer?: ReactNode;
}) {
  const { sessions: lives, refresh } = useLiveSessions();
  const reduce = useReducedMotion();
  const [query, setQuery] = useState('');
  const [menuKey, setMenuKey] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const navRef = useRef<HTMLElement>(null);

  const rows = useMemo(() => mergeLive(p.state, lives), [p.state, lives]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? rows.filter((r) => `${r.title} ${r.host} ${r.project}`.toLowerCase().includes(q)) : rows;
  }, [rows, query]);

  const rowVariants = reduce ? { hidden: { opacity: 0 }, shown: { opacity: 1 }, exit: { opacity: 0 } } : leafIn;

  const closeMenu = (refocus = true) => {
    const key = menuKey;
    setMenuKey(null);
    if (refocus && key) requestAnimationFrame(() => navRef.current?.querySelector<HTMLElement>(`[data-more="${CSS.escape(key)}"]`)?.focus());
  };
  const finishRename = (r: Row, save: boolean) => {
    setRenaming(null);
    const t = draft.trim();
    if (save && r.live && t && t !== r.title) renameSession(r.live.id, t).catch((e) => console.error(e)).finally(refresh);
  };
  const onNavKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.defaultPrevented) return;
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
    const navs = Array.from(navRef.current?.querySelectorAll<HTMLElement>('[data-nav]') ?? []);
    const i = navs.indexOf(e.target as HTMLElement);
    if (i < 0 || !keys.includes(e.key)) return;
    e.preventDefault();
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? navs.length - 1 : i + (e.key === 'ArrowDown' ? 1 : -1);
    navs[next]?.focus();
  };

  let lastGroup = -1;

  return (
    <nav ref={navRef} aria-label="Chats" onKeyDown={onNavKey} className="flex h-full min-h-0 w-full flex-col border-r border-border bg-[var(--bg)]">
      <div className="p-4 pb-3"><CanopyWordmark /></div>
      <div className="flex flex-col gap-2 px-3 pb-2">
        <button
          type="button"
          onClick={p.onNewChat}
          className="flex h-9 w-full items-center justify-center gap-2 rounded-[var(--radius-s)] bg-[var(--accent-fill)] text-[13px] font-medium text-white"
        >
          <Plus size={16} />
          New chat
        </button>
        <label className="flex h-8 items-center gap-2 rounded-[var(--radius-s)] border border-border bg-[var(--raised)] px-2 text-text-3">
          <Search size={14} aria-hidden />
          <input
            type="search"
            aria-label="Search chats"
            placeholder="Search chats"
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
      <div className="px-3 pb-1">
        <button type="button" data-nav aria-current={p.home ? 'page' : undefined} onClick={p.onHome} className={`${navCls} ${p.home ? 'bg-[var(--raised)] text-text' : 'text-text-2'}`}>
          <Home size={16} />
          Home
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        <motion.div variants={leafStagger} initial="hidden" animate="shown">
          <AnimatePresence initial={false}>
            {shown.map((r) => {
              const g = groupOf(r.last, p.now);
              const header = g !== lastGroup;
              lastGroup = g;
              const active = r.key === p.activeKey && !p.home;
              return (
                <motion.div key={r.key} variants={rowVariants} initial="hidden" animate="shown" exit="exit" className="group relative">
                  {header && <div className="px-2 pb-1 pt-3 text-[11px] font-medium text-text-3">{GROUPS[g]}</div>}
                  <div
                    className="relative"
                    onContextMenu={(e) => {
                      if (!r.live) return;
                      e.preventDefault();
                      setMenuKey(r.key);
                    }}
                  >
                    {renaming === r.key ? (
                      <div className={navCls}>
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
                          className="h-6 min-w-0 flex-1 rounded-[4px] border border-border bg-transparent px-1 text-[13px] text-text"
                        />
                      </div>
                    ) : (
                      <button
                        type="button"
                        data-nav
                        aria-current={active ? 'true' : undefined}
                        onClick={() => p.onOpen(r.key)}
                        className={`${navCls} ${active ? 'bg-[var(--raised)] text-text' : 'text-text-2'}`}
                      >
                        <span className="size-1.5 shrink-0 rounded-full" style={{ background: r.host === 'STREAM-PC' ? 'var(--stream)' : 'var(--main)' }} aria-hidden />
                        <span className="min-w-0 flex-1 truncate">{r.title}</span>
                        {r.status === 'working' && (
                          <motion.span
                            role="img"
                            aria-label="Working"
                            className="size-1.5 shrink-0 rounded-full"
                            style={{ background: 'var(--working)' }}
                            {...(reduce ? {} : breathe)}
                          />
                        )}
                        {r.status === 'waiting' && <Hand size={14} aria-label="Waiting on you" className="shrink-0" style={{ color: 'var(--waiting)' }} />}
                        <span className={`text-[12px] text-text-3 tabular-nums ${r.live ? 'group-hover:invisible group-focus-within:invisible' : ''}`}>{ago(r.last, p.now)}</span>
                      </button>
                    )}
                    {r.live && renaming !== r.key && (
                      <div className="absolute right-1 top-0 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100">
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
                  </div>
                </motion.div>
              );
            })}
          </AnimatePresence>
        </motion.div>
      </div>
      <div className="flex items-center justify-between border-t border-border px-3 py-2">
        <button type="button" onClick={p.onSettings} className="flex h-8 items-center gap-2 rounded-[var(--radius-s)] px-2 text-[13px] text-text-2 hover:bg-hover hover:text-text">
          <Settings size={16} />
          Settings
        </button>
        {p.footer}
      </div>
    </nav>
  );
}
