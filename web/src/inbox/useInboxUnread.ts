import { useEffect, useState } from 'react';
import { fetchInboxItems, inboxConnectors, useConnectors } from '../connectors/api';
import { LINEAR_NO_PROJECT } from '../connectors/inboxFilters';
import { seedInboxSeen, unseenInboxItems, useInboxSeen } from '../connectors/inboxSeen';
import type { InboxItem, InboxProvider } from '../connectors/inboxModel';

const EVERY = 5 * 60_000;

export function useInboxUnread(): number {
  const { list } = useConnectors();
  const seen = useInboxSeen();
  const [items, setItems] = useState<InboxItem[]>([]);
  const key = [...['github', 'linear'], ...inboxConnectors(list).map((c) => c.id)].filter((p) => list?.find((c) => c.id === p)?.status.signedIn).join(',');

  useEffect(() => {
    if (!key) { setItems([]); return; }
    const providers = key.split(',') as InboxProvider[];
    let stale = false;
    const load = async () => {
      const loaded: InboxProvider[] = [];
      const results = await Promise.all(providers.map(async (p) => {
        try { const r = await fetchInboxItems(p, { state: 'open', mine: false }); loaded.push(p); return r; } catch { return []; }
      }));
      if (stale) return;
      const all = results.flat();
      setItems(all);
      void seedInboxSeen(all, loaded);
    };
    void load();
    const t = setInterval(() => void load(), EVERY);
    return () => { stale = true; clearInterval(t); };
  }, [key]);

  const teams = new Set(seen?.hiddenLinearTeams);
  const projects = new Set(seen?.hiddenLinearProjects);
  const visible = items.filter((i) => i.provider !== 'linear' || (!(i.teamId && teams.has(i.teamId)) && !projects.has(i.projectId?.trim() || LINEAR_NO_PROJECT)));
  return unseenInboxItems(seen, visible).length;
}
