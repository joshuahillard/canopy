import { useMemo, useState } from 'react';
import { AgentCard } from './AgentCard';
import type { Session, State } from './shared';
import { MachineBadge } from './StatusBadge';
import { Tree } from './Tree';

type Filter = 'all' | 'working' | 'waiting' | 'done';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: 'All' }, { id: 'working', label: 'Working' },
  { id: 'waiting', label: 'Waiting' }, { id: 'done', label: 'Done' },
];

function matches(s: Session, f: Filter): boolean {
  if (f === 'all') return true;
  if (f === 'done') return s.status === 'idle' || s.status === 'ended';
  return s.status === f;
}

export function Agents({ state, selected, onSelect, onOpen }: {
  state: State;
  selected: string | null;
  onSelect: (key: string) => void;
  onOpen: (key: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  const sessions = Object.values(state.sessions);
  const groups = useMemo(() => {
    const out = new Map<string, Session[]>();
    const list = Object.values(state.sessions)
      .filter((x) => matches(x, filter))
      .sort((a, b) => b.last_seen.localeCompare(a.last_seen));
    for (const s of list) out.set(s.host, [...(out.get(s.host) ?? []), s]);
    return [...out.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [state, filter]);
  const sel = selected ? state.sessions[selected] : undefined;

  return (
    <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', fontFamily: 'Inter, sans-serif' }}>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'inline-flex', alignSelf: 'flex-start', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: 2 }}>
          {FILTERS.map((f) => {
            const on = f.id === filter;
            return (
              <button key={f.id} onClick={() => setFilter(f.id)} style={{
                border: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, fontWeight: 500,
                padding: '6px 14px', borderRadius: 6,
                background: on ? 'var(--surface-2)' : 'transparent',
                color: on ? 'var(--text)' : 'var(--text-2)',
                transition: 'background 180ms ease-out, color 180ms ease-out',
              }}>
                {f.label} <span style={{ color: 'var(--text-3)' }}>{sessions.filter((s) => matches(s, f.id)).length}</span>
              </button>
            );
          })}
        </div>
        {groups.length === 0 && <div style={{ color: 'var(--text-3)', fontSize: 14 }}>No sessions match this filter.</div>}
        {groups.map(([host, list]) => (
          <section key={host} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <MachineBadge host={host} />
              <span style={{ color: 'var(--text-3)', fontSize: 12 }}>{list.length}</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 16 }}>
              {list.map((s) => (
                <div key={s.key} onClickCapture={() => onSelect(s.key)}>
                  <AgentCard session={s} selected={s.key === selected} onOpen={onOpen} />
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
      <aside style={{ width: 440, flexShrink: 0, background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 12, padding: 20, position: 'sticky', top: 0 }}>
        <div style={{ fontSize: 16, fontWeight: 600, marginBottom: 12 }}>Tree</div>
        {sel ? <Tree session={sel} /> : <div style={{ color: 'var(--text-3)', fontSize: 14 }}>Select an agent to see its tree.</div>}
      </aside>
    </div>
  );
}
