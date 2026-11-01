import { useMemo, useState } from 'react';
import { AgentCard } from './AgentCard';
import type { Session, State } from './shared';
import { Tree } from './Tree';
import { PageHeader, Panel, Segmented } from './ui';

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
    <div className="flex flex-col gap-4">
      <PageHeader title="Agents" subtitle={`${sessions.length} sessions across ${new Set(sessions.map((s) => s.host)).size} machines`} />
      <div className="flex h-8 items-center">
        <Segmented<Filter>
          value={filter}
          onChange={setFilter}
          options={FILTERS.map((f) => ({ value: f.id, label: `${f.label} ${sessions.filter((s) => matches(s, f.id)).length}` }))}
        />
      </div>
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          {groups.length === 0 && <div className="text-sm text-text-3">No sessions match this filter.</div>}
          <div className="grid items-start gap-3" style={{ gridAutoFlow: 'column', gridAutoColumns: 'minmax(300px, 1fr)', overflowX: 'auto' }}>
            {groups.map(([host, list]) => (
              <section key={host} className="flex min-w-0 flex-col gap-2 rounded-lg border border-border bg-surface p-3">
                <div className="flex h-6 items-center gap-2 px-1 text-xs text-text-3">
                  <span className="text-text-2">{host}</span>
                  <span className="tabular-nums">{list.length}</span>
                </div>
                <div className="flex flex-col gap-2">
                  {list.map((s) => (
                    <div key={s.key} onClickCapture={() => onSelect(s.key)}>
                      <AgentCard session={s} selected={s.key === selected} onOpen={onOpen} />
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </div>
        <Panel title="Tree" glass className="sticky top-0 w-[440px] shrink-0">
          {sel ? <Tree session={sel} /> : <div className="text-sm text-text-3">Select an agent to see its tree.</div>}
        </Panel>
      </div>
    </div>
  );
}
