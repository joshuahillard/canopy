import { useEffect, useRef, useState } from 'react';
import { ListFilter } from 'lucide-react';
import { DEFAULT_INBOX_FILTERS, linearProjectOptions } from '../connectors/inboxFilters';
import type { InboxFilters, InboxTime } from '../connectors/inboxFilters';
import { setHiddenLinear } from '../connectors/inboxSeen';
import type { InboxItem, InboxKind, InboxProvider, LinearTeam } from '../connectors/inboxModel';
import { IconButton } from '../ui';

interface Props {
  provider: InboxProvider;
  f: InboxFilters;
  set: (patch: Partial<InboxFilters>) => void;
  items: InboxItem[];
  teams: LinearTeam[];
  hiddenTeams: string[];
  active: boolean;
  cloned?: string[];
}

const TIMES: { value: InboxTime; label: string }[] = [
  { value: 'all', label: 'All time' }, { value: 'day', label: 'Today' }, { value: 'week', label: 'Last 7 days' }, { value: 'month', label: 'Last 30 days' },
];
const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) {
  return (
    <label className="flex min-h-8 cursor-pointer items-center gap-2 rounded-[var(--r-control)] px-2 hover:bg-[var(--hover)]">
      <input type="checkbox" checked={checked} onChange={onChange} />
      <span className="min-w-0 truncate">{label}</span>
    </label>
  );
}

const Heading = ({ children }: { children: string }) => <div className="px-2 pt-2 text-[length:var(--fs-meta)] text-[var(--text-2)]">{children}</div>;

export function InboxFiltersMenu({ provider, f, set, items, teams, hiddenTeams, active, cloned = [] }: Props) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const linear = provider === 'linear';

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [open]);

  const statuses = (linear ? ['open', 'closed'] : ['open', 'draft', 'closed', 'merged']) as (keyof InboxFilters['status'])[];
  const repos = [...new Set([...cloned, ...items.map((i) => i.repo).filter(Boolean)])].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  const shows: { kind: InboxKind; label: string }[] = [{ kind: 'issue', label: 'Issues' }, { kind: 'pr', label: 'Pull requests' }];

  return (
    <div ref={box} className="relative">
      <IconButton icon={ListFilter} label="Filters" active={open || active} aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((o) => !o)} />
      {open && (
        <div role="group" aria-label="Inbox filters" className="cg-glass-sm absolute right-0 top-full z-20 mt-1 max-h-[60vh] w-64 overflow-y-auto border border-[var(--border)] p-1 text-[length:var(--fs-body)]">
          <Check label="Assigned to me" checked={f.assignedToMe} onChange={() => set({ assignedToMe: !f.assignedToMe })} />
          <Heading>Status</Heading>
          {statuses.map((s) => <Check key={s} label={s[0].toUpperCase() + s.slice(1)} checked={f.status[s]} onChange={() => set({ status: { ...f.status, [s]: !f.status[s] } })} />)}
          {!linear && <>
            <Heading>Show</Heading>
            {shows.map(({ kind, label }) => <Check key={kind} label={label} checked={!f.hiddenKinds.includes(kind)} onChange={() => set({ hiddenKinds: toggle(f.hiddenKinds, kind) as InboxKind[] })} />)}
          </>}
          <Heading>Time</Heading>
          <div className="px-2 pb-1">
            <select aria-label="Time" className="st-input w-full" value={f.time} onChange={(e) => set({ time: e.target.value as InboxTime })}>
              {TIMES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </div>
          {linear ? <>
            <Heading>Teams</Heading>
            {teams.map((t) => <Check key={t.id} label={t.name} checked={!hiddenTeams.includes(t.id)} onChange={() => void setHiddenLinear({ teams: toggle(hiddenTeams, t.id) })} />)}
            <Heading>Projects</Heading>
            {linearProjectOptions(items).map((p) => <Check key={p.id} label={p.name} checked={!f.hiddenLinearProjects.includes(p.id)} onChange={() => void setHiddenLinear({ projects: toggle(f.hiddenLinearProjects, p.id) })} />)}
          </> : <>
            <Heading>Repositories</Heading>
            {repos.map((r) => <Check key={r} label={r} checked={!f.hiddenProjects.includes(r)} onChange={() => set({ hiddenProjects: toggle(f.hiddenProjects, r) })} />)}
          </>}
          <button type="button" className="mt-1 min-h-8 w-full rounded-[var(--r-control)] px-2 text-left text-[var(--text-2)] underline hover:bg-[var(--hover)]" onClick={() => { set({ ...DEFAULT_INBOX_FILTERS }); if (linear) void setHiddenLinear({ teams: [], projects: [] }); }}>Reset filters</button>
        </div>
      )}
    </div>
  );
}
