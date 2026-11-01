import { useMemo, useState } from 'react';
import { FlowPanel } from './FlowPanel';
import type { Session, State } from './shared';
import { PageHeader, Segmented } from './ui';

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
  const list = useMemo(
    () => sessions.filter((x) => matches(x, filter))
      .sort((a, b) => b.last_seen.localeCompare(a.last_seen) || b.started.localeCompare(a.started)),
    [state, filter],
  );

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
      {list.length === 0 && <div className="text-sm text-text-3">No sessions match this filter.</div>}
      <div className="flex flex-col gap-4">
        {list.map((s) => (
          <FlowPanel key={s.key} session={s} selected={s.key === selected} onSelect={onSelect} onOpen={onOpen} />
        ))}
      </div>
    </div>
  );
}
