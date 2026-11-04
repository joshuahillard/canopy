import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Bot, Search } from 'lucide-react';
import type { State } from '../shared';
import { cleanTitle } from '../sessions';
import { statusColor, type Status } from '../StatusBadge';
import { agentCardText, chatCardText } from './cardText';
import { modelLabel } from './Card';

interface Row { kind: 'chat' | 'agent'; key: string; agentId?: string; title: string; sub: string; status: Status; text: string }

function rows(state: State, origin: string): Row[] {
  const sessions = Object.values(state.sessions).sort((a, b) => Date.parse(b.last_seen) - Date.parse(a.last_seen));
  const out: Row[] = [];
  for (const s of sessions) {
    const title = cleanTitle(s.ask);
    out.push({ kind: 'chat', key: s.key, title, sub: [s.host, modelLabel(s.model), s.project ?? s.cwd?.split(/[\\/]/).pop()].filter(Boolean).join(' · '), status: s.status, text: chatCardText(title, s.key, origin) });
    const agents = Object.values(s.subagents).sort((a, b) => Date.parse(b.started) - Date.parse(a.started));
    for (const a of agents) {
      const label = a.description ?? a.reason ?? a.agent_type ?? 'Agent';
      out.push({ kind: 'agent', key: s.key, agentId: a.agent_id, title: a.reason ?? a.description ?? label, sub: [a.agent_type, modelLabel(a.model), title].filter(Boolean).join(' · '), status: a.status, text: agentCardText(label, s.key, a.agent_id, origin) });
    }
  }
  return out;
}

/** Searchable list of recent chats and their dispatches. One click adds a card. */
export function ChatPicker({ state, onPick, onClose }: { state: State; onPick: (text: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const all = useMemo(() => rows(state, location.origin), [state]);
  const list = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return all.filter((r) => terms.every((t) => `${r.title} ${r.sub}`.toLowerCase().includes(t))).slice(0, 60);
  }, [all, q]);

  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => { setActive(0); }, [q]);
  useEffect(() => {
    const down = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) onClose(); };
    document.addEventListener('mousedown', down);
    return () => document.removeEventListener('mousedown', down);
  }, [onClose]);
  useEffect(() => { root.current?.querySelector<HTMLElement>(`[data-row="${active}"]`)?.scrollIntoView({ block: 'nearest' }); }, [active]);

  return (
    <div ref={root} className="bd-picker glass" role="dialog" aria-label="Add from chat"
      onKeyDown={(e) => {
        if (e.key === 'Escape') { e.preventDefault(); onClose(); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, list.length - 1)); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
        else if (e.key === 'Enter') { e.preventDefault(); if (list[active]) onPick(list[active].text); }
        e.stopPropagation();
      }}>
      <label className="bd-picker-search">
        <Search size={13} aria-hidden />
        <input ref={input} className="st-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chats and agents" aria-label="Search chats and agents"
          role="combobox" aria-autocomplete="list" aria-expanded={list.length > 0} aria-controls={`${id}-list`}
          aria-activedescendant={list[active] ? `${id}-${active}` : undefined} />
      </label>
      <div id={`${id}-list`} className="bd-picker-list" role="listbox" aria-label="Chats">
        {list.length === 0 && <div className="bd-picker-empty">No chats match.</div>}
        {list.map((r, i) => (
          <div key={`${r.key}/${r.agentId ?? ''}`} id={`${id}-${i}`} data-row={i} role="option" aria-selected={i === active}
            className={`st-tab bd-picker-row ${r.kind === 'agent' ? 'is-agent' : ''} ${i === active ? 'is-active' : ''}`}
            onMouseMove={() => setActive(i)} onClick={() => onPick(r.text)}>
            {r.kind === 'agent' ? <Bot size={12} style={{ color: statusColor(r.status) }} aria-hidden /> : <span className="bd-chip-dot" style={{ background: statusColor(r.status) }} aria-hidden />}
            <span className="min-w-0 flex-1">
              <span className="block truncate" title={r.title}>{r.title}</span>
              <span className="block truncate text-[12px] text-text-3" title={r.sub}>{r.sub}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
