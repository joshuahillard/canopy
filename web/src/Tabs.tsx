import { useEffect, useMemo, useRef } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import { AnimatePresence, Reorder, motion, useReducedMotion } from 'motion/react';
import { Plus, X } from 'lucide-react';
import { CanopyMark } from './CanopyMark';
import { mergeLive } from './Sidebar';
import type { State } from './shared';
import type { LiveSessionInfo } from './api';
import { liveIdFromKey } from './api';
import { BrandLogo, logoFor } from './logos';
import { engineOf } from './models';
import { cleanTitle } from './sessions';
import { useTitles } from './useSession';
import { leafIn, leafSpring } from './ui/motion';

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
}) {
  const titles = useTitles();
  const reduce = useReducedMotion();
  const scrollRef = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => {
    const list = mergeLive(p.state, p.lives, titles);
    return new Map(list.map((r) => [r.key, r]));
  }, [p.state, p.lives, titles]);

  const variants = reduce ? { hidden: { opacity: 0 }, shown: { opacity: 1 }, exit: { opacity: 0 } } : leafIn;

  const allIds = useMemo(() => ['home', ...p.tabKeys], [p.tabKeys]);

  useEffect(() => {
    const el = scrollRef.current?.querySelector<HTMLElement>('[data-tab-active="1"]');
    el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [p.active, p.tabKeys]);

  const focusTab = (id: string) => {
    document.getElementById(`aw-tab-${id === 'home' ? 'home' : encodeURIComponent(id)}`)?.focus();
  };

  const onListKey = (e: KeyboardEvent) => {
    const i = allIds.indexOf(p.active);
    if (i < 0) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      focusTab(allIds[(i + 1) % allIds.length]);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      focusTab(allIds[(i - 1 + allIds.length) % allIds.length]);
    } else if (e.key === 'Home') {
      e.preventDefault();
      focusTab('home');
    } else if (e.key === 'End') {
      e.preventDefault();
      focusTab(allIds[allIds.length - 1]);
    }
  };

  const onTabKey = (key: string, e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      p.onActivate(key);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (key === 'home') return;
      e.preventDefault();
      p.onClose(key);
    }
  };

  const onAuxClick = (key: string, e: MouseEvent) => {
    if (e.button === 1 && key !== 'home') {
      e.preventDefault();
      p.onClose(key);
    }
  };

  const renderChatTab = (key: string) => {
    const row = rows.get(key);
    const session = sessionForKey(p.state, p.lives, key);
    const selected = p.active === key;
    const working = row?.status === 'working';
    const model = row?.model ?? session?.model ?? null;
    const title = tabTitle(key, titles, row, session?.ask ?? undefined);
    const id = `aw-tab-${encodeURIComponent(key)}`;
    return (
      <Reorder.Item
        key={key}
        value={key}
        as="div"
        className="aw-tab-item"
        initial={false}
        dragListener={!reduce}
      >
        <motion.div
          layout={!reduce}
          transition={leafSpring}
          variants={variants}
          initial="hidden"
          animate="shown"
          exit="exit"
          role="tab"
          id={id}
          aria-selected={selected}
          tabIndex={selected ? 0 : -1}
          data-tab-active={selected ? '1' : undefined}
          className={`aw-tab ${selected ? 'is-active' : ''}`}
          onClick={() => p.onActivate(key)}
          onKeyDown={(e) => onTabKey(key, e)}
          onAuxClick={(e) => onAuxClick(key, e)}
        >
          <BrandLogo kind={logoFor(model, engineOf(model))} size={14} className="text-text-3" />
          <span className="aw-tab-title">{title}</span>
          {working && <CanopyMark size={14} blooming className="shrink-0" />}
          <button
            type="button"
            className="aw-tab-close"
            aria-label={`Close ${title}`}
            onClick={(e) => { e.stopPropagation(); p.onClose(key); }}
          >
            <X size={14} aria-hidden />
          </button>
        </motion.div>
      </Reorder.Item>
    );
  };

  const homeSelected = p.active === 'home';

  return (
    <div className="aw-tabbar">
      <div
        role="tablist"
        aria-label="Open chats"
        className="aw-tabbar-inner"
        onKeyDown={onListKey}
      >
        <button
          type="button"
          role="tab"
          id="aw-tab-home"
          aria-selected={homeSelected}
          tabIndex={homeSelected ? 0 : -1}
          className={`aw-tab aw-tab-home ${homeSelected ? 'is-active' : ''}`}
          onClick={() => p.onActivate('home')}
          onKeyDown={(e) => onTabKey('home', e)}
        >
          <CanopyMark size={16} className="shrink-0" />
          <span className="aw-tab-title">Home</span>
        </button>
        <div className="aw-tab-scroll" ref={scrollRef}>
          <Reorder.Group
            axis="x"
            values={p.tabKeys}
            onReorder={p.onReorder}
            className="aw-tab-reorder"
            as="div"
          >
            <AnimatePresence initial={false} mode="popLayout">
              {p.tabKeys.map((key) => renderChatTab(key))}
            </AnimatePresence>
          </Reorder.Group>
          <button type="button" className="aw-tab-add" aria-label="New chat" onClick={p.onNewChat}>
            <Plus size={16} aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}
