import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, FileText, MessageSquare, Search, Zap } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { leafIn } from './ui/motion';
import { GlassOverlay } from './ui/GlassOverlay';
import type { Session } from './shared';
import { cleanTitle } from './sessions';
import { formatKeys } from './shortcuts';
import { statusColor, type Status } from './StatusBadge';
import { useVaultSearch, type VaultHit } from './vault/palette'; // board lane

interface Row { cmd?: PaletteCommand; item?: Item; note?: VaultHit }

interface Item {
  sessionKey: string;
  subagentId?: string;
  title: string;
  sub: string;
  hay: string;
  status?: Status;
}

function buildItems(sessions: Record<string, Session>): Item[] {
  const list = Object.values(sessions ?? {});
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

export interface PaletteCommand { id: string; label: string; keys?: string; run: () => void; status?: boolean }

export function Palette({
  open,
  sessions,
  onPick,
  onClose,
  commands,
}: {
  open: boolean;
  sessions: Record<string, Session>;
  onPick: (sessionKey: string, subagentId?: string) => void;
  onClose: () => void;
  commands: PaletteCommand[];
}) {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const reduce = useReducedMotion();

  useEffect(() => {
    if (open) {
      setQ('');
      setIdx(0);
      input.current?.focus();
    }
  }, [open]);

  const all = useMemo(() => buildItems(sessions), [sessions]);
  const notes = useVaultSearch(q, open);
  const shown = useMemo<Row[]>(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const cmds: Row[] = commands
      .filter((c) => terms.every((t) => c.label.toLowerCase().includes(t)))
      .map((c) => ({ cmd: c }));
    const chats: Row[] = all
      .filter((it) => terms.every((t) => it.hay.includes(t) || it.title.toLowerCase().includes(t)))
      .map((item) => ({ item }));
    return [...cmds, ...chats].slice(0, 50 - Math.min(notes.length, 8)).concat(notes.slice(0, 8).map((note) => ({ note })));
  }, [all, commands, q, notes]);

  useEffect(() => setIdx(0), [q]);
  useEffect(() => {
    document.getElementById(`palette-opt-${idx}`)?.scrollIntoView({ block: 'nearest' });
  }, [idx]);

  const pick = (r: Row) => {
    if (r.cmd?.status) return;
    if (r.cmd) {
      onClose();
      r.cmd.run();
    } else if (r.note) {
      onClose();
      window.location.href = r.note.href;
    } else if (r.item) {
      onPick(r.item.sessionKey, r.item.subagentId);
      onClose();
    }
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
      if (it && !it.cmd?.status) pick(it);
    }
  };

  return (
    <GlassOverlay open={open} onClose={onClose} label="Command palette">
      <div className="flex items-center gap-2.5 border-b border-border px-4 py-3.5">
        <Search size={16} className="shrink-0 text-text-3" aria-hidden />
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKey}
          placeholder="Run a command or jump to a chat, agent or note"
          role="combobox"
          aria-label="Command palette"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-autocomplete="list"
          aria-activedescendant={shown[idx] ? `palette-opt-${idx}` : undefined}
          spellCheck={false}
          className="w-full bg-transparent text-[15px] text-text outline-none focus-visible:underline focus-visible:decoration-[var(--focus-ring)] focus-visible:underline-offset-4 placeholder:text-text-3"
        />
      </div>
      <ul ref={listRef} id="palette-list" role="listbox" aria-label="Results" className="max-h-[50vh] overflow-y-auto p-1">
        {shown.length === 0 && <li role="presentation" className="px-3 py-2 text-[13px] text-text-3">No agent matches this search.</li>}
        {shown.map((r, i) => {
          const it = r.item;
          const key = r.cmd ? `cmd/${r.cmd.id}` : r.note ? `note/${r.note.path}` : `${it!.sessionKey}/${it!.subagentId ?? ''}`;
          const groupOf = (x: Row) => (x.cmd ? (x.cmd.status ? 'Status' : 'Actions') : x.note ? 'Notes' : 'Chats');
          const group = groupOf(r);
          const heading = i === 0 || groupOf(shown[i - 1]) !== group;
          const statusRow = !!r.cmd?.status;
          return (
            <Fragment key={key}>
              {heading && <li role="presentation" className="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-text-3">{group}</li>}
              <motion.li
                id={`palette-opt-${i}`}
                role={statusRow ? 'presentation' : 'option'}
                aria-selected={statusRow ? undefined : i === idx}
                aria-disabled={statusRow || undefined}
                variants={reduce ? { hidden: { opacity: 0 }, shown: { opacity: 1 } } : leafIn}
                initial="hidden"
                animate="shown"
                onMouseMove={() => { if (!statusRow) setIdx(i); }}
                {...(!statusRow ? { onClick: () => pick(r) } : {})}
                className={`min-h-[34px] rounded-[var(--radius-s)] px-3 py-1.5 ${statusRow ? 'text-text-3 cursor-default' : `cursor-pointer ${i === idx ? 'bg-hover' : ''}`}`}
              >
                {r.cmd ? (
                  <div className="flex items-center gap-2.5 text-[14px] text-text">
                    {!statusRow && <Zap size={14} className="shrink-0 text-text-3" aria-hidden />}
                    <span className="min-w-0 flex-1 truncate">{r.cmd.label}</span>
                    {r.cmd.keys && !statusRow && <kbd className="nk-kbd ml-auto shrink-0">{formatKeys(r.cmd.keys)}</kbd>}
                  </div>
                ) : r.note ? (
                  <div className="flex items-center gap-2.5">
                    <FileText size={14} className="shrink-0 text-text-3" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] text-text" title={r.note.path}>{r.note.title}</div>
                      <div className="truncate text-[12px] text-text-3">{r.note.snippet || r.note.path}</div>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2.5">
                    {it!.subagentId ? <Bot size={14} className="shrink-0 text-text-3" aria-hidden /> : <MessageSquare size={14} className="shrink-0 text-text-3" aria-hidden />}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[14px] text-text">
                        {it!.status && (
                          <>
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: statusColor(it!.status) }} aria-hidden />
                            <span className="sr-only">{it!.status}:</span>
                          </>
                        )}
                        <span className="truncate">{it!.title}</span>
                      </div>
                      <div className="truncate text-[12px] text-text-3">{it!.sub}</div>
                    </div>
                  </div>
                )}
              </motion.li>
            </Fragment>
          );
        })}
      </ul>
      <div className="flex items-center gap-3 border-t border-border px-4 py-2 text-[12px] text-text-3">
        <span><kbd className="nk-kbd">Enter</kbd> open</span>
        <span><kbd className="nk-kbd">Esc</kbd> close</span>
      </div>
    </GlassOverlay>
  );
}
