import { useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { ago } from '../sidebarRows';
import { ConnectorIcon } from './ConnectorIcon';
import { fetchInboxItems, useConnectors } from './api';
import { inboxFetchState, inboxItemRef, loadInboxFilters } from './inboxFilters';
import { markInboxSeen, seedInboxSeen, unseenInboxItems, useInboxSeen } from './inboxSeen';
import type { InboxItem as ModelItem, InboxProvider } from './inboxModel';
import { openWorkItem } from './route';

export type InboxItem = ModelItem & { source: string; icon: string };

/** Unseen GitHub and Linear work items for every signed-in connector, newest first. Checks every 2 minutes.
 *  The first fetch is remembered as seen, so existing items do not badge; opening an item clears it. */
export function useConnectorInbox() {
  const { list } = useConnectors();
  const seen = useInboxSeen();
  const sources = (['github', 'linear'] as const).filter((id) => list?.find((c) => c.id === id)?.status.signedIn);
  const key = sources.join(',');
  const [all, setAll] = useState<InboxItem[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => Promise.all(key.split(',').filter(Boolean).map(async (p) => {
      // Same query as the provider's page, like MonoCode's unseen poll (useInboxUnseen uses the saved filters).
      const f = loadInboxFilters(p as InboxProvider);
      try { return (await fetchInboxItems(p as InboxProvider, { state: inboxFetchState(f), mine: f.assignedToMe })).map((i) => ({ ...i, source: p, icon: p })); } catch { return []; }
    })).then((r) => { const next = r.flat(); if (live) { setAll(next); void seedInboxSeen(next); } });
    void load();
    const t = setInterval(load, 120_000);
    return () => { live = false; clearInterval(t); };
  }, [key]);
  return useMemo(() => {
    const hiddenTeams = new Set(seen?.hiddenLinearTeams), hiddenProjects = new Set(seen?.hiddenLinearProjects);
    const shown = all.filter((i) => i.provider !== 'linear' || (!hiddenTeams.has(i.teamId ?? '') && !hiddenProjects.has(i.projectId?.trim() || '~none')));
    return (unseenInboxItems(seen, shown) as InboxItem[]).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }, [all, seen]);
}

const SOURCES = [{ id: 'github', name: 'GitHub', icon: 'github' }, { id: 'linear', name: 'Linear', icon: 'linear' }];
const openConnections = () => window.dispatchEvent(new CustomEvent('canopy:open-settings', { detail: 'connections' }));

/** Top of the Inbox: a button per source that shows only its items, and a plus that opens Connections. Labels drop to logos in a narrow column. */
export function InboxBar({ items, source, onSource }: { items: InboxItem[]; source: string | null; onSource: (id: string | null) => void }) {
  const { list } = useConnectors();
  return <div className="cn-inbox-bar mb-1 flex items-center gap-1 px-1 pt-1" role="group" aria-label="Inbox sources">
    {SOURCES.map((s) => {
      const on = !!list?.find((c) => c.id === s.id)?.status.signedIn;
      const n = items.filter((i) => i.source === s.id).length;
      return <button key={s.id} type="button" aria-pressed={source === s.id} title={on ? `Show only ${s.name}` : `Connect ${s.name}`}
        onClick={() => (on ? onSource(source === s.id ? null : s.id) : openConnections())}
        className={`inline-flex h-7 min-w-0 items-center gap-1.5 rounded-[var(--radius-s)] border border-border px-2 text-[length:var(--fs-meta)] ${source === s.id ? 'bg-[var(--raised)] text-text' : 'text-text-2 hover:bg-hover'}${on ? '' : ' opacity-60'}`}>
        <ConnectorIcon id={s.id} icon={s.icon} size={14} /><span className="cn-inbox-label truncate">{s.name}</span>{n > 0 && <span className="text-text-3">{n}</span>}
      </button>;
    })}
    <button type="button" aria-label="Add a connection" title="Add a connection" onClick={openConnections}
      className="grid size-7 shrink-0 place-items-center rounded-[var(--radius-s)] border border-border text-text-2 hover:bg-hover"><Plus size={14} aria-hidden /></button>
  </div>;
}

/** The Inbox section for connector items. Rows are sized like chat rows; a click marks the item seen and opens it. */
export function ConnectorInbox({ items, now }: { items: InboxItem[]; now: number }) {
  if (!items.length) return null;
  return <section aria-label="Linear and GitHub" className="mb-2">
    <div className="flex items-center justify-between px-3 pb-1 pt-2">
      <h3 className="text-[length:var(--fs-meta)] text-text">Linear and GitHub</h3>
      <button type="button" onClick={() => void markInboxSeen(items)} className="rounded-[var(--radius-s)] px-1.5 py-0.5 text-[length:var(--fs-meta)] text-text-2 hover:bg-hover">Mark all seen</button>
    </div>
    <ul>
      {items.map((i) => <li key={`${i.provider}:${i.id}`}>
        <button type="button" onClick={() => { void markInboxSeen([i]); openWorkItem(i.provider, `${i.provider}:${i.id}`); }}
          className="flex w-full flex-col gap-1 rounded-[var(--radius-m)] px-3 py-2.5 text-left transition-colors hover:bg-hover">
          <span className="line-clamp-2 break-words text-[length:var(--fs-title)] font-medium leading-snug text-[color:var(--text-primary)]">
            <span className="aw-unread-dot" role="img" aria-label="Unseen" />{i.title}
          </span>
          <span className="flex min-w-0 items-center gap-1.5 text-[length:var(--fs-meta)] text-text-2">
            <span className="flex shrink-0"><ConnectorIcon id={i.source} icon={i.icon} size={12} /></span>
            <span className="min-w-0 flex-1 truncate">{inboxItemRef(i)} · {i.repo}</span>
            <span className="shrink-0">{ago(Date.parse(i.updatedAt) || now, now)}</span>
          </span>
        </button>
      </li>)}
    </ul>
  </section>;
}
