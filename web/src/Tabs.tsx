import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import { AnimatePresence, PresenceContext, Reorder, useReducedMotion } from 'motion/react';
import { ChevronLeft, ChevronRight, MessagesSquare, Plus, X } from 'lucide-react';
import { CanopyMark } from './CanopyMark';
import { Shimmer } from './ui/Shimmer';
import { mergeLive, workingChats } from './Sidebar';
import { dashboardActivity } from './numbers';
import type { State } from './shared';
import type { LiveSessionInfo } from './api';
import { chatLabel, rowKeyOf } from './shell';
import { useTitles } from './useSession';

/** Flat tabs of equal width that shrink to fit the bar; a long title fades out at the right edge. All neutral, no accent. Inline so it lands after shell.css and wins. */
const TAB_CSS = `
.aw-tab { margin: 0; width: auto; max-width: var(--tab-max); min-width: var(--tab-min); flex: 0 0 auto; padding-right: var(--space-r-2); }
.aw-tab::before { inset: 0; border-radius: 0; border: none; background: transparent; box-shadow: none; -webkit-backdrop-filter: none; backdrop-filter: none; }
.aw-tab:not(.is-active):hover::before { background: var(--hover); }
.aw-tab.is-active::before { background: var(--hover); box-shadow: inset 0 -2px 0 var(--text); -webkit-backdrop-filter: none; backdrop-filter: none; }
.aw-tab-reorder { flex: 0 0 auto; width: max-content; min-width: min-content; }
.aw-tab-item { flex: 0 0 auto; max-width: var(--tab-max); min-width: var(--tab-min); }
.aw-tab-title { color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; -webkit-mask-image: linear-gradient(to right, black calc(100% - var(--space-r-5)), transparent); mask-image: linear-gradient(to right, black calc(100% - var(--space-r-5)), transparent); }
.aw-tab .shimmer-text { animation: none; color: inherit; }
.aw-tab-mark path, .aw-tab-mark rect { fill: var(--text-2); }
.aw-tab.is-active .aw-tab-mark path, .aw-tab.is-active .aw-tab-mark rect { fill: var(--text); }
.aw-tab-close, .aw-tab > svg { flex-shrink: 0; }
.aw-tab-arrow { flex: 0 0 auto; display: grid; place-items: center; width: 28px; height: 28px; margin: auto 4px; padding: 0; border: none; border-radius: var(--radius-s); background: transparent; color: var(--text-3); cursor: pointer; }
.aw-tab-arrow:hover { background: var(--hover); color: var(--text); }
`;

function TabTitle({ title, working, suffix }: { title: string; working: boolean; suffix?: string }) {
  return <span className="aw-tab-title">{working ? <Shimmer text={title}>{title}</Shimmer> : title}{suffix && <span className="ml-1 text-text-3"> {suffix}</span>}</span>;
}

// AnimatePresence initial={false} would otherwise hand the mark initial=false and freeze its loop at frame 0.
const TabMark = memo(function TabMark() {
  return <PresenceContext.Provider value={null}><CanopyMark size={12} blooming className="aw-tab-mark shrink-0" /></PresenceContext.Provider>;
});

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
  // Set by an arrow click so the arrows appearing (which resizes the row) do not snap the open tab back into view; cleared when the tab or tab set changes.
  const manual = useRef(false);
  const rows = useMemo(() => {
    const list = mergeLive(p.state, p.lives, titles);
    return new Map(list.map((r) => [r.key, r]));
  }, [p.state, p.lives, titles]);
  // Same rule as the sidebar's Working list: a chat is working while its main session or a subagent is.
  const workingKeys = useMemo(() => {
    const now = Date.now();
    return new Set(workingChats([...rows.values()], dashboardActivity(p.state, p.lives, now).chats, now).map((c) => c.key));
  }, [rows, p.state, p.lives]);

  const chatActive = p.active !== 'home';

  const [more, setMore] = useState({ left: false, right: false });
  useEffect(() => {
    const sc = scrollRef.current;
    if (!sc) return;
    const update = () => {
      const left = sc.scrollLeft > 0;
      const right = sc.scrollLeft + sc.clientWidth < sc.scrollWidth - 1;
      setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
    };
    update();
    sc.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(sc);
    sc.querySelectorAll('.aw-tab-reorder, .aw-tab-item').forEach((n) => ro.observe(n));
    window.addEventListener('resize', update);
    return () => { sc.removeEventListener('scroll', update); window.removeEventListener('resize', update); ro.disconnect(); };
  }, [p.tabKeys, p.showNewChat, p.listDrawer]);

  const scrollTabs = (dir: -1 | 1) => {
    const sc = scrollRef.current;
    manual.current = true;
    if (sc) sc.scrollBy({ left: dir * sc.clientWidth * 0.8, behavior: reduce ? 'auto' : 'smooth' });
  };

  // Keep the open tab fully visible. Widths change after first paint (titles arrive, enter animation), so re-run on every size change of the row.
  useEffect(() => {
    const sc = scrollRef.current;
    if (!chatActive || !sc) return;
    manual.current = false;
    const reveal = () => {
      if (manual.current) return;
      const el = sc.querySelector<HTMLElement>('[data-tab-active="1"]');
      if (!el) return;
      const a = el.getBoundingClientRect();
      const b = sc.getBoundingClientRect();
      const pad = 8;
      if (a.right > b.right - pad) sc.scrollLeft += a.right - b.right + pad;
      else if (a.left < b.left + pad) sc.scrollLeft -= b.left + pad - a.left;
    };
    const ro = new ResizeObserver(reveal);
    ro.observe(sc);
    sc.querySelectorAll('.aw-tab-reorder, .aw-tab-item, .aw-tab').forEach((n) => ro.observe(n));
    // The shell's columns animate after a window resize without resizing the row, so poll for a moment after each one.
    let t = 0, t2 = 0;
    const settle = () => {
      reveal();
      window.clearInterval(t); window.clearTimeout(t2);
      t = window.setInterval(reveal, 150);
      t2 = window.setTimeout(() => window.clearInterval(t), 1500);
    };
    settle();
    window.addEventListener('resize', settle);
    return () => { ro.disconnect(); window.removeEventListener('resize', settle); window.clearInterval(t); window.clearTimeout(t2); };
  }, [p.active, p.tabKeys, chatActive, titles]);

  const focusTab = (id: string) => {
    document.getElementById(`aw-tab-${encodeURIComponent(id)}`)?.focus();
  };

  const onListKey = (e: KeyboardEvent) => {
    // Arrows move on from the focused tab, which is no longer the open one after the first press.
    const focused = p.tabKeys.findIndex((k) => (e.target as HTMLElement).id === `aw-tab-${encodeURIComponent(k)}`);
    const i = focused >= 0 ? focused : p.tabKeys.indexOf(chatActive ? p.active : '');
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

  // A chat started here keeps its tab under live:<id>; its row, session and working state are under the hook key.
  const tabTitle = (key: string) => {
    const rowKey = rowKeyOf(key, p.lives, p.state.sessions);
    return chatLabel(rows.get(rowKey), p.state.sessions[rowKey]?.ask);
  };

  const renderChatTab = (key: string) => {
    const rowKey = rowKeyOf(key, p.lives, p.state.sessions);
    const row = rows.get(rowKey);
    const session = p.state.sessions[rowKey] ?? null;
    const selected = chatActive && p.active === key;
    const working = workingKeys.has(rowKey) || row?.status === 'working';
    const title = tabTitle(key);
    const project = session?.project || row?.live?.cwd?.split(/[\\/]/).filter(Boolean).pop() || '';
    const clash = !!project && p.tabKeys.some(other => other !== key && tabTitle(other) === title);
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
          title={clash ? `${title} (${project})` : title}
          aria-label={working ? `${title}, working` : clash ? `${title}, ${project}` : title}
          onClick={() => p.onActivate(key)}
          onKeyDown={(e) => onTabKey(key, e)}
          onAuxClick={(e) => onAuxClick(key, e)}
        >
          {working ? <TabMark /> : <CanopyMark size={12} className="aw-tab-mark shrink-0" />}
          <TabTitle title={title} working={working} suffix={clash ? project : undefined} />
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
        {more.left && (
          <button type="button" className="aw-tab-arrow" aria-label="Scroll tabs left" tabIndex={-1} onClick={() => scrollTabs(-1)}>
            <ChevronLeft size={16} aria-hidden />
          </button>
        )}
        <div className="aw-tab-scroll" ref={scrollRef}>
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
        {more.right && (
          <button type="button" className="aw-tab-arrow" aria-label="Scroll tabs right" tabIndex={-1} onClick={() => scrollTabs(1)}>
            <ChevronRight size={16} aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}
