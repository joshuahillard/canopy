import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { Session } from './shared';

const UI = 'var(--font-ui, Inter, system-ui, sans-serif)';
const MONO = 'var(--font-mono, "JetBrains Mono", ui-monospace, monospace)';

interface Item {
  sessionKey: string;
  subagentId?: string;
  title: string;
  sub: string;
  hay: string;
  waiting: boolean;
}

function buildItems(sessions: Session[] | Record<string, Session>): Item[] {
  const list = Array.isArray(sessions) ? sessions : Object.values(sessions ?? {});
  const items: Item[] = [];
  for (const s of list) {
    const st = s.status as string;
    const project = s.project ?? s.cwd ?? s.session_id;
    items.push({
      sessionKey: s.key,
      title: s.ask ?? project,
      sub: `${project}  ${s.host}`,
      hay: [project, s.host, s.ask, s.model, s.cwd].filter(Boolean).join(' ').toLowerCase(),
      waiting: st === 'waiting' || st === 'idle',
    });
    for (const a of Object.values(s.subagents ?? {})) {
      items.push({
        sessionKey: s.key,
        subagentId: a.agent_id,
        title: a.reason ?? a.description ?? a.agent_type ?? a.agent_id,
        sub: `${project}  ${s.host}  subagent`,
        hay: [project, s.host, a.reason, a.description, a.agent_type, s.ask].filter(Boolean).join(' ').toLowerCase(),
        waiting: false,
      });
    }
  }
  return items;
}

/**
 * Ctrl+K / Cmd+K toggles: closes when open, otherwise calls onOpen (main.tsx may also bind it itself).
 * onPick receives the session key and, for a subagent row, its agent_id.
 */
export function Palette({
  open,
  sessions,
  onPick,
  onClose,
  onOpen,
}: {
  open: boolean;
  sessions: Session[] | Record<string, Session>;
  onPick: (sessionKey: string, subagentId?: string) => void;
  onClose: () => void;
  onOpen?: () => void;
}) {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    const h = (ev: KeyboardEvent) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        if (open) onClose();
        else onOpen?.();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose, onOpen]);

  useEffect(() => {
    if (open) {
      setQ('');
      setIdx(0);
      input.current?.focus();
    }
  }, [open]);

  const all = useMemo(() => buildItems(sessions), [sessions]);
  const shown = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter((it) => terms.every((t) => it.hay.includes(t) || it.title.toLowerCase().includes(t))).slice(0, 50);
  }, [all, q]);

  useEffect(() => setIdx(0), [q]);
  useEffect(() => {
    listRef.current?.children[idx]?.scrollIntoView({ block: 'nearest' });
  }, [idx]);

  const pick = (it: Item) => {
    onPick(it.sessionKey, it.subagentId);
    onClose();
  };

  const onKey = (ev: React.KeyboardEvent) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      onClose();
    } else if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      setIdx((i) => Math.min(shown.length - 1, i + 1));
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      setIdx((i) => Math.max(0, i - 1));
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      const it = shown[idx];
      if (it) pick(it);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-40" onMouseDown={onClose}>
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
            className="mx-auto mt-[12vh] w-[min(560px,calc(100vw-24px))]"
            style={{ background: 'var(--panel, #121215)', boxShadow: '0 8px 32px rgba(0,0,0,0.4)', fontFamily: UI, color: 'var(--text, #ededf0)' }}
            onMouseDown={(e) => e.stopPropagation()}
            role="dialog"
            aria-label="Jump to agent"
          >
            <input
              ref={input}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={onKey}
              placeholder="Jump to an agent by project, host, reason or ask"
              spellCheck={false}
              className="w-full bg-transparent px-5 py-4 outline-none"
              style={{ fontSize: 15, borderBottom: '1px solid var(--hairline, #1e1e23)', color: 'var(--text, #ededf0)' }}
            />
            <ul ref={listRef} className="max-h-[50vh] overflow-y-auto py-1">
              {shown.length === 0 && (
                <li className="px-5 py-3" style={{ fontSize: 14, color: 'var(--faint, #5e5e68)' }}>
                  No agent matches this search.
                </li>
              )}
              {shown.map((it, i) => {
                const sel = i === idx;
                return (
                  <li
                    key={`${it.sessionKey}/${it.subagentId ?? ''}`}
                    onMouseMove={() => setIdx(i)}
                    onClick={() => pick(it)}
                    className="cursor-pointer px-5 py-2"
                    style={{ background: sel ? 'rgba(255,255,255,0.04)' : 'transparent' }}
                  >
                    <div className="truncate" style={{ fontSize: 14, color: sel || it.waiting ? 'var(--accent, #5b8def)' : 'var(--text, #ededf0)' }}>
                      {it.title}
                    </div>
                    <div className="truncate" style={{ fontFamily: MONO, fontSize: 12.5, color: 'var(--dim, #9a9aa3)' }}>
                      {it.sub}
                    </div>
                  </li>
                );
              })}
            </ul>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
