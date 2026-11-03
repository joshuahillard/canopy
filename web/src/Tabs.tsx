import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import { AnimatePresence, PresenceContext, Reorder, motion, useReducedMotion } from 'motion/react';
import { MessagesSquare, Plus, X } from 'lucide-react';
import { CanopyMark } from './CanopyMark';
import { Shimmer } from './ui/Shimmer';
import { mergeLive, workingChats } from './Sidebar';
import { dashboardActivity } from './numbers';
import type { State } from './shared';
import type { LiveSessionInfo } from './api';
import { liveIdFromKey } from './api';
import { BrandLogo, logoFor } from './logos';
import { engineOf } from './models';
import { cleanTitle } from './sessions';
import { useTitles } from './useSession';
import { leafIn } from './ui/motion';

/** Only the open chat is a bubble; a long title fades out instead of cutting. Inline so it lands after shell.css and wins. */
const TAB_CSS = `
.aw-tab::before { background: transparent; border-color: transparent; box-shadow: none; }
.aw-tab:not(.is-active):hover::before { background: var(--hover); }
.aw-tab.is-active::before { background: var(--pill); border-color: color-mix(in srgb, var(--accent-text) 35%, var(--glass-edge)); box-shadow: var(--glass-highlight), var(--shadow-1); }
.aw-tab-item { max-width: 320px; }
.aw-tab-title { text-overflow: clip; }
.aw-tab-title.is-clipped {
  -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent);
  mask-image: linear-gradient(to right, #000 calc(100% - 28px), transparent);
}
`;

/** The title span; it gets is-clipped (the fade mask) only when the text is wider than the tab leaves room for. */
function TabTitle({ title, working }: { title: string; working: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => el.classList.toggle('is-clipped', el.scrollWidth > el.clientWidth + 1);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    if (el.parentElement) ro.observe(el.parentElement);
    // A late title, a shimmer swap or a web font changes the text width without resizing the span.
    const mo = new MutationObserver(check);
    mo.observe(el, { childList: true, characterData: true, subtree: true });
    void document.fonts?.ready.then(check);
    return () => { ro.disconnect(); mo.disconnect(); };
  }, [title, working]);
  return <span ref={ref} className="aw-tab-title">{working ? <Shimmer text={title}>{title}</Shimmer> : title}</span>;
}

// AnimatePresence initial={false} would otherwise hand the mark initial=false and freeze its loop at frame 0.
const TabMark = memo(function TabMark() {
  return <PresenceContext.Provider value={null}><CanopyMark size={12} blooming className="aw-tab-mark shrink-0" /></PresenceContext.Provider>;
});

function tabTitle(key: string, titles: Record<string, string>, row: ReturnType<typeof mergeLive>[number] | undefined, ask: string | undefined): string {
  if (titles[key]) return titles[key];
  if (ask?.trim()) return cleanTitle(ask);
  if (row?.live?.title?.trim()) return row.live.title.trim();
  return 'New chat';
}

function sessionForKey(state: State, lives: LiveSessionInfo[], key: string) {
  const liveId = liveIdFromKey(key);
  const managed = liveId ? lives.find((s) => s.id === liveId) : undefined;
  const hookKey = managed?.claudeSessionId
    ? Object.keys(state.sessions).find((k) => state.sessions[k].session_id === managed.claudeSessionId)
    : undefined;
  return state.sessions[hookKey ?? key] ?? null;
}

export function Tabs(p: {
  active: string;
  tabKeys: string[];
  state: State;
  lives: LiveSessionInfo[];
  onActivate: (key: string) => void;
  onClose: (key: string) => void;
  onReorder: (keys: string[]) => void;
  onNewChat: () => void;
  /** False when the chat list column is open, since its header already has New chat. */
  showNewChat: boolean;
  listDrawer?: boolean;
  onOpenListDrawer?: () => void;
}) {
  const titles = useTitles();
  const reduce = useReducedMotion();
  const scrollRef = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => {
    const list = mergeLive(p.state, p.lives, titles);
    return new Map(list.map((r) => [r.key, r]));
  }, [p.state, p.lives, titles]);
  // Same rule as the sidebar's Working list: a chat is working while its main session or a subagent is.
  const workingKeys = useMemo(() => {
    const now = Date.now();
    return new Set(workingChats([...rows.values()], dashboardActivity(p.state, p.lives, now).chats, now).map((c) => c.key));
  }, [rows, p.state, p.lives]);

  const variants = reduce ? { hidden: { opacity: 0 }, shown: { opacity: 1 }, exit: { opacity: 0 } } : leafIn;

  const chatActive = p.active !== 'home';

  // Keep the open tab fully visible. Widths change after first paint (titles arrive, enter animation), so re-run on every size change of the row.
  useEffect(() => {
    const sc = scrollRef.current;
    if (!chatActive || !sc) return;
    const reveal = () => {
      const el = sc.querySelector<HTMLElement>('[data-tab-active="1"]');
      if (!el) return;
      const a = el.getBoundingClientRect();
      const b = sc.getBoundingClientRect();
      const pad = 8;
      if (a.right > b.right - pad) sc.scrollLeft += a.right - b.right + pad;
      else if (a.left < b.left + pad) sc.scrollLeft -= b.left + pad - a.left;
    };
    reveal();
    const ro = new ResizeObserver(reveal);
    ro.observe(sc);
    sc.querySelectorAll('.aw-tab-reorder, .aw-tab-item, .aw-tab').forEach((n) => ro.observe(n));
    const t = window.setInterval(reveal, 150);
    const t2 = window.setTimeout(() => window.clearInterval(t), 1500);
    return () => { ro.disconnect(); window.clearInterval(t); window.clearTimeout(t2); };
  }, [p.active, p.tabKeys, chatActive, titles]);

  const focusTab = (id: string) => {
    document.getElementById(`aw-tab-${encodeURIComponent(id)}`)?.focus();
  };

  const onListKey = (e: KeyboardEvent) => {
    const i = p.tabKeys.indexOf(chatActive ? p.active : '');
    if (i < 0 && e.key !== 'Home' && e.key !== 'End') return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = i < 0 ? 0 : (i + 1) % p.tabKeys.length;
      focusTab(p.tabKeys[next]);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = i < 0 ? p.tabKeys.length - 1 : (i - 1 + p.tabKeys.length) % p.tabKeys.length;
      focusTab(p.tabKeys[next]);
    } else if (e.key === 'Home') {
      e.preventDefault();
      if (p.tabKeys[0]) focusTab(p.tabKeys[0]);
    } else if (e.key === 'End') {
      e.preventDefault();
      const last = p.tabKeys[p.tabKeys.length - 1];
      if (last) focusTab(last);
    }
  };

  const onTabKey = (key: string, e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      p.onActivate(key);
    } else if (e.key === 'Delete') {
      e.preventDefault();
      const i = p.tabKeys.indexOf(key);
      const neighbor = p.tabKeys[i + 1] ?? p.tabKeys[i - 1];
      p.onClose(key);
      if (neighbor) requestAnimationFrame(() => focusTab(neighbor));
      else document.getElementById('main')?.focus();
    }
  };

  const onCloseKey = (key: string, e: KeyboardEvent) => {
    if (e.key === 'Delete') {
      e.preventDefault();
      p.onClose(key);
    }
  };

  const onAuxClick = (key: string, e: MouseEvent) => {
    if (e.button === 1) {
      e.preventDefault();
      p.onClose(key);
    }
  };

  if (p.tabKeys.length === 0) {
    if (!p.listDrawer) return null;
    return (
      <div className="aw-tabbar">
        <button type="button" className="aw-tabbar-list-btn" aria-label="Open chat list" title="Open chat list" onClick={p.onOpenListDrawer}>
          <MessagesSquare size={16} aria-hidden />
        </button>
      </div>
    );
  }

  const renderChatTab = (key: string) => {
    const row = rows.get(key);
    const session = sessionForKey(p.state, p.lives, key);
    const selected = chatActive && p.active === key;
    const working = workingKeys.has(key) || row?.status === 'working';
    const model = row?.model ?? session?.model ?? null;
    const title = tabTitle(key, titles, row, session?.ask ?? undefined);
    const id = `aw-tab-${encodeURIComponent(key)}`;
    return (
      <Reorder.Item
        key={key}
        value={key}
        as="div"
        role="presentation"
        className="aw-tab-item"
        initial={false}
        dragListener={!reduce}
      >
        <button
          type="button"
          role="tab"
          id={id}
          aria-selected={selected}
          tabIndex={selected ? 0 : -1}
          aria-keyshortcuts="Delete"
          data-tab-active={selected ? '1' : undefined}
          className={`aw-tab ${selected ? 'is-active' : ''}`}
          title={title}
          aria-label={working ? `${title}, working` : title}
          onClick={() => p.onActivate(key)}
          onKeyDown={(e) => onTabKey(key, e)}
          onAuxClick={(e) => onAuxClick(key, e)}
        >
          {working ? <TabMark /> : <BrandLogo kind={logoFor(model, engineOf(model))} size={12} className="text-text-3 shrink-0" />}
          <TabTitle title={title} working={working} />
        </button>
        <button
          type="button"
          className="aw-tab-close"
          tabIndex={-1}
          aria-hidden
          title={`Close ${title}`}
          aria-label={`Close ${title}`}
          onClick={(e) => { e.stopPropagation(); p.onClose(key); }}
          onKeyDown={(e) => onCloseKey(key, e)}
        >
          <X size={12} aria-hidden />
        </button>
      </Reorder.Item>
    );
  };

  return (
    <div className="aw-tabbar">
      <style>{TAB_CSS}</style>
      {p.listDrawer && (
        <button type="button" className="aw-tabbar-list-btn" aria-label="Open chat list" title="Open chat list" onClick={p.onOpenListDrawer}>
          <MessagesSquare size={16} aria-hidden />
        </button>
      )}
      <div className="aw-tabbar-inner">
        {/* The mouse wheel scrolls the tab row sideways; the row hides its scrollbar. */}
        <div className="aw-tab-scroll" ref={scrollRef}
          onWheel={(e) => { const el = scrollRef.current; if (el && e.deltaY && !e.deltaX) el.scrollLeft += e.deltaY; }}>
          <Reorder.Group
            axis="x"
            values={p.tabKeys}
            onReorder={p.onReorder}
            className="aw-tab-reorder"
            as="div"
            role="tablist"
            aria-label="Open chats"
            onKeyDown={onListKey}
          >
            <AnimatePresence initial={false} mode="popLayout">
              {p.tabKeys.map((key) => renderChatTab(key))}
            </AnimatePresence>
          </Reorder.Group>
          {p.showNewChat && (
            <button type="button" className="aw-tab-add" aria-label="New chat" onClick={p.onNewChat}>
              <Plus size={14} aria-hidden />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
