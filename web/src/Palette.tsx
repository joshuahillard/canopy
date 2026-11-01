import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { GlassOverlay } from './ui/GlassOverlay';
import type { Session } from './shared';
import { cleanTitle } from './sessions';
import { statusColor, type Status } from './StatusBadge';

interface Item {
  sessionKey: string;
  subagentId?: string;
  title: string;
  sub: string;
  hay: string;
  status?: Status;
}

function buildItems(sessions: Session[] | Record<string, Session>): Item[] {
  const list = Array.isArray(sessions) ? sessions : Object.values(sessions ?? {});
  const sorted = [...list].sort((a, b) => Date.parse(b.last_seen) - Date.parse(a.last_seen));
  const items: Item[] = [];
  for (const s of sorted) {
    const folder = s.cwd?.split(/[\/]/).filter(Boolean).pop() ?? s.project ?? 'unknown';
    const title = cleanTitle(s.ask);
    items.push({
      sessionKey: s.key,
      title,
      sub: `${folder}  ${s.host}`,
      hay: [title, folder, s.project, s.host, s.ask, s.model, s.cwd].filter(Boolean).join(' ').toLowerCase(),
      status: s.status as Status,
    });
    for (const a of Object.values(s.subagents ?? {})) {
      const reason = a.reason ?? a.description ?? a.agent_type ?? a.agent_id;
      items.push({
        sessionKey: s.key,
        subagentId: a.agent_id,
        title: reason,
        sub: `${folder}  ${s.host}  subagent`,
        hay: [folder, s.host, a.reason, a.description, a.agent_type, s.ask].filter(Boolean).join(' ').toLowerCase(),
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
    if (ev.key === 'ArrowDown') {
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
    <GlassOverlay open={open} onClose={onClose} label="Search sessions">
      <div className="flex items-center gap-2.5 border-b border-border px-4 py-3.5">
        <Search size={16} className="shrink-0 text-text-3" aria-hidden />
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKey}
          placeholder="Jump to an agent by project, host, reason or ask"
          role="combobox"
          aria-label="Search sessions"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-autocomplete="list"
          aria-activedescendant={shown[idx] ? `palette-opt-${idx}` : undefined}
          spellCheck={false}
          className="w-full bg-transparent text-[15px] text-text outline-none focus-visible:underline focus-visible:decoration-[var(--focus-ring)] focus-visible:underline-offset-4 placeholder:text-text-3"
        />
      </div>
      <ul ref={listRef} id="palette-list" role="listbox" aria-label="Sessions" className="max-h-[50vh] overflow-y-auto p-1">
        {shown.length === 0 && <li role="presentation" className="px-3 py-2 text-[13px] text-text-3">No agent matches this search.</li>}
        {shown.map((it, i) => (
          <li
            key={`${it.sessionKey}/${it.subagentId ?? ''}`}
            id={`palette-opt-${i}`}
            role="option"
            aria-selected={i === idx}
            onMouseMove={() => setIdx(i)}
            onClick={() => pick(it)}
            className={`min-h-[30px] cursor-pointer rounded-[var(--radius-s)] px-3 py-1.5 ${i === idx ? 'bg-hover' : ''}`}
          >
            <div className="flex items-center gap-2 text-[14px] text-text">
              {it.status && (
                <>
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ background: statusColor(it.status) }}
                    aria-hidden
                  />
                  <span className="sr-only">{it.status}:</span>
                </>
              )}
              <span className="truncate">{it.title}</span>
            </div>
            <div className="truncate text-[12px] text-text-3">{it.sub}</div>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-3 border-t border-border px-4 py-2 text-[12px] text-text-3">
        <span><kbd className="nk-kbd">Enter</kbd> open</span>
        <span><kbd className="nk-kbd">Esc</kbd> close</span>
      </div>
    </GlassOverlay>
  );
}
