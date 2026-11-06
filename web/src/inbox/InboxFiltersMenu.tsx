import { useEffect, useMemo, useRef, useState } from 'react';
import { ListFilter } from 'lucide-react';
import { IconButton } from '../ui';
import { DEFAULT_INBOX_FILTERS, linearProjectOptions, type InboxFilters, type InboxTime } from '../connectors/inboxFilters';
import type { InboxItem, InboxProvider, LinearTeam } from '../connectors/inboxModel';
import { setHiddenLinear } from '../connectors/inboxSeen';

const TIMES: { id: InboxTime; label: string }[] = [{ id: 'all', label: 'All time' }, { id: 'day', label: 'Today' }, { id: 'week', label: 'Last 7 days' }, { id: 'month', label: 'Last 30 days' }];
const STATUSES = ['open', 'draft', 'closed', 'merged'] as const;
const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

const Check = ({ on, label, onChange }: { on: boolean; label: string; onChange: () => void }) =>
  <label className="flex min-h-8 cursor-pointer items-center gap-2 rounded-[var(--r-control)] px-2 text-[length:var(--fs-body)] text-[color:var(--text-primary)] hover:bg-[var(--hover)]">
    <input type="checkbox" checked={on} onChange={onChange} />{label}
  </label>;
const Heading = ({ children }: { children: string }) => <p className="px-2 pb-0.5 pt-2 text-[length:var(--fs-meta)] text-[color:var(--text-2)]">{children}</p>;

export function InboxFiltersMenu({ provider, f, set, items, teams, hiddenTeams, active, cloned = [] }: {
  provider: InboxProvider; f: InboxFilters; set: (p: Partial<InboxFilters>) => void; items: InboxItem[]; teams: LinearTeam[]; hiddenTeams: string[]; active: boolean; cloned?: string[];
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const linear = provider === 'linear';
  // Every repo cloned on this device, plus any repo an item comes from, so each can be ticked or unticked.
  const repos = useMemo(() => [...new Set([...cloned, ...items.map((i) => i.repo)])].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })), [cloned, items]);
  const projects = useMemo(() => linearProjectOptions(items), [items]);
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); };
  }, [open]);
  return <div ref={box} className="relative">
    <IconButton icon={ListFilter} label="Filters" active={open || active} aria-expanded={open} aria-haspopup="true" onClick={() => setOpen((v) => !v)} />
    {open && <div role="group" aria-label="Inbox filters" className="cg-glass-sm absolute right-0 top-9 z-20 max-h-[60vh] w-64 overflow-y-auto rounded-[var(--r-control)] border border-[var(--border)] p-1">
      <Check on={f.assignedToMe} label="Assigned to me" onChange={() => set({ assignedToMe: !f.assignedToMe })} />
      <Heading>Status</Heading>
      {STATUSES.filter((s) => !linear || s === 'open' || s === 'closed').map((s) =>
        <Check key={s} on={f.status[s]} label={s[0].toUpperCase() + s.slice(1)} onChange={() => set({ status: { ...f.status, [s]: !f.status[s] } })} />)}
      {!linear && <>
        <Heading>Show</Heading>
        <Check on={!f.hiddenKinds.includes('issue')} label="Issues" onChange={() => set({ hiddenKinds: toggle(f.hiddenKinds, 'issue') })} />
        <Check on={!f.hiddenKinds.includes('pr')} label="Pull requests" onChange={() => set({ hiddenKinds: toggle(f.hiddenKinds, 'pr') })} />
      </>}
      <Heading>Time</Heading>
      <select aria-label="Time" value={f.time} onChange={(e) => set({ time: e.target.value as InboxTime })} className="st-input mx-2 !w-[calc(100%-1rem)]">
        {TIMES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
      </select>
      {linear ? <>
        <Heading>Teams</Heading>
        {teams.map((t) => <Check key={t.id} on={!hiddenTeams.includes(t.id)} label={t.name} onChange={() => void setHiddenLinear({ teams: toggle(hiddenTeams, t.id) })} />)}
        <Heading>Projects</Heading>
        {projects.map((p) => <Check key={p.id} on={!f.hiddenLinearProjects.includes(p.id)} label={p.name} onChange={() => void setHiddenLinear({ projects: toggle(f.hiddenLinearProjects, p.id) })} />)}
      </> : <>
        <Heading>Repositories</Heading>
        {repos.map((r) => <Check key={r} on={!f.hiddenProjects.includes(r)} label={r} onChange={() => set({ hiddenProjects: toggle(f.hiddenProjects, r) })} />)}
      </>}
      <button type="button" className="mx-2 my-2 text-[length:var(--fs-meta)] text-[color:var(--text-2)] underline" onClick={() => { set({ ...DEFAULT_INBOX_FILTERS }); if (linear) void setHiddenLinear({ teams: [], projects: [] }); }}>Reset filters</button>
    </div>}
  </div>;
}
