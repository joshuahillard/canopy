import { useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { safeHref } from '../safeHref';
import { ago } from '../sidebarRows';
import { ConnectorIcon } from './ConnectorIcon';
import { runAction, useConnectors } from './api';

export interface InboxItem { source: string; icon: string; id: string; title: string; detail: string; url: string; at: string; repo?: string }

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
        className={`inline-flex h-7 min-w-0 items-center gap-1.5 rounded-[var(--radius-s)] border border-border px-2 text-[length:var(--fs-meta)] ${source === s.id ? 'bg-[var(--raised)] text-text' : 'text-text-2 hover:bg-hover'}${on ? '' : ' opacity-60'}`}>
        <ConnectorIcon id={s.id} icon={s.icon} size={14} /><span className="cn-inbox-label truncate">{s.name}</span>{n > 0 && <span className="text-text-3">{n}</span>}
      </button>;
    })}
    <button type="button" aria-label="Add a connection" title="Add a connection" onClick={openConnections}
      className="grid size-7 shrink-0 place-items-center rounded-[var(--radius-s)] border border-border text-text-2 hover:bg-hover"><Plus size={14} aria-hidden /></button>
  </div>;
}

/** The Inbox section for connector items. Each row opens the item on its own site. */
export function ConnectorInbox({ items: all, now }: { items: InboxItem[]; now: number }) {
  const [text, setText] = useState('');
  const [repo, setRepo] = useState('');
  const withRepo = useMemo(() => all.map((i) => ({ ...i, repo: i.repo ?? (i.source === 'github' ? i.detail.split(' · ').pop() : undefined) })), [all]);
  const gh = withRepo.length > 0 && withRepo.every((i) => i.source === 'github');
  const repos = useMemo(() => [...new Set(withRepo.map((i) => i.repo).filter((r): r is string => !!r))].sort(), [withRepo]);
  const q = text.trim().toLowerCase();
  const items = withRepo.filter((i) => (!gh || !repo || i.repo === repo) && (!q || `${i.title} ${i.detail}`.toLowerCase().includes(q)));
  if (!all.length) return null;
  return <section aria-label="Linear and GitHub" className="mb-2">
    <h3 className="px-3 pb-1 pt-2 text-[length:var(--fs-meta)] text-text-2">Linear and GitHub</h3>
    <div className="flex gap-1 px-2 pb-1">
      <input type="search" aria-label="Search inbox" placeholder="Search" value={text} onChange={(e) => setText(e.target.value)} className="h-7 min-w-0 flex-1 rounded-[var(--radius-s)] border border-border bg-transparent px-2 text-[length:var(--fs-meta)] text-text" />
      {gh && <select aria-label="Repository" value={repo} onChange={(e) => setRepo(e.target.value)} className="h-7 min-w-0 max-w-[45%] rounded-[var(--radius-s)] border border-border bg-transparent px-1 text-[length:var(--fs-meta)] text-text">
        <option value="">All repos</option>{repos.map((r) => <option key={r} value={r}>{r}</option>)}
      </select>}
    </div>
    <ul>
      {items.map((i) => <li key={`${i.source}:${i.id}`}>
        <a href={safeHref(i.url)} target="_blank" rel="noreferrer" className="flex items-start gap-2 rounded-[var(--radius-s)] px-3 py-1.5 hover:bg-hover">
          <span className="mt-0.5 shrink-0"><ConnectorIcon id={i.source} icon={i.icon} size={14} /></span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[length:var(--fs-body)] text-text">{i.title}</span>
            <span className="block truncate text-[length:var(--fs-meta)] text-text-2">{i.detail} · {ago(Date.parse(i.at), now)}</span>
          </span>
        </a>
      </li>)}
    </ul>
  </section>;
}
