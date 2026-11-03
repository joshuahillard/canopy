import { useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { safeHref } from '../safeHref';
import { ago } from '../sidebarRows';
import { ConnectorIcon } from './ConnectorIcon';
import { runAction, useConnectors } from './api';

export interface InboxItem { source: string; icon: string; id: string; title: string; detail: string; url: string; at: string }

/** Unread Linear and GitHub inbox items for every signed-in connector with an inbox action, newest first. Checks every 2 minutes. */
export function useConnectorInbox() {
  const { list } = useConnectors();
  const sources = (list ?? []).filter((c) => c.status.signedIn && c.actions.some((a) => a.name === 'inbox')).map((c) => `${c.id}:${c.icon}`).join(',');
  const [items, setItems] = useState<InboxItem[]>([]);
  useEffect(() => {
    let live = true;
    const load = () => Promise.all(sources.split(',').filter(Boolean).map(async (s) => {
      const [id, icon] = s.split(':');
      try {
        const r = await runAction<{ items: (Omit<InboxItem, 'source' | 'icon'> & { unread: boolean })[] }>(id, 'inbox');
        return r.items.filter((i) => i.unread).map(({ unread: _, ...i }) => ({ ...i, source: id, icon }));
      } catch { return []; }
    })).then((all) => { if (live) setItems(all.flat().sort((a, b) => b.at.localeCompare(a.at))); });
    void load();
    const t = setInterval(load, 120_000);
    return () => { live = false; clearInterval(t); };
  }, [sources]);
  return items;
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
        className={`inline-flex h-7 min-w-0 items-center gap-1.5 rounded-[var(--radius-s)] border border-border px-2 text-[12px] ${source === s.id ? 'bg-[var(--raised)] text-text' : 'text-text-2 hover:bg-hover'}${on ? '' : ' opacity-60'}`}>
        <ConnectorIcon id={s.id} icon={s.icon} size={14} /><span className="cn-inbox-label truncate">{s.name}</span>{n > 0 && <span className="text-text-3">{n}</span>}
      </button>;
    })}
    <button type="button" aria-label="Add a connection" title="Add a connection" onClick={openConnections}
      className="grid size-7 shrink-0 place-items-center rounded-[var(--radius-s)] border border-border text-text-2 hover:bg-hover"><Plus size={14} aria-hidden /></button>
  </div>;
}

/** The Inbox section for connector items. Each row opens the item on its own site. */
export function ConnectorInbox({ items, now }: { items: InboxItem[]; now: number }) {
  if (!items.length) return null;
  return <section aria-label="Linear and GitHub" className="mb-2">
    <h3 className="px-3 pb-1 pt-2 text-[12px] text-text-3">Linear and GitHub</h3>
    <ul>
      {items.map((i) => <li key={`${i.source}:${i.id}`}>
        <a href={safeHref(i.url)} target="_blank" rel="noreferrer" className="flex items-start gap-2 rounded-[var(--radius-s)] px-3 py-1.5 hover:bg-hover">
          <span className="mt-0.5 shrink-0"><ConnectorIcon id={i.source} icon={i.icon} size={14} /></span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13px] text-text">{i.title}</span>
            <span className="block truncate text-[12px] text-text-3">{i.detail} · {ago(Date.parse(i.at), now)}</span>
          </span>
        </a>
      </li>)}
    </ul>
  </section>;
}
