import { useEffect, useState } from 'react';
import { fetchInboxItems, useConnectors } from '../connectors/api';
import type { InboxItem, InboxProvider } from '../connectors/inboxModel';
import { LINEAR_NO_PROJECT } from '../connectors/inboxFilters';
import { seedInboxSeen, unseenInboxItems, useInboxSeen } from '../connectors/inboxSeen';

const EVERY = 5 * 60_000;

/** Count of unread open GitHub and Linear items across connected sources, for the sidebar. */
export function useInboxUnread(): number {
  const { list } = useConnectors();
  const seen = useInboxSeen();
  const [items, setItems] = useState<InboxItem[]>([]);
  const sources = (['github', 'linear'] as InboxProvider[]).filter((p) => list?.find((c) => c.id === p)?.status.signedIn).join(',');
  useEffect(() => {
    if (!sources) { setItems([]); return; }
    let live = true;
    const load = () => Promise.all(sources.split(',').map((p) => fetchInboxItems(p as InboxProvider, { state: 'open' }).then((r) => ({ p, r }), () => ({ p, r: null }))))
      .then((all) => {
        if (!live) return;
        const flat = all.flatMap((a) => a.r ?? []);
        setItems(flat);
        void seedInboxSeen(flat, all.filter((a) => a.r).map((a) => a.p));
      });
    void load();
    const t = setInterval(() => void load(), EVERY);
    return () => { live = false; clearInterval(t); };
  }, [sources]);
  const hiddenTeams = new Set(seen?.hiddenLinearTeams ?? []);
  const hiddenProjects = new Set(seen?.hiddenLinearProjects ?? []);
  const visible = items.filter((i) => i.provider !== 'linear' || (!hiddenTeams.has(i.teamId ?? '') && !hiddenProjects.has(i.projectId?.trim() || LINEAR_NO_PROJECT)));
  return unseenInboxItems(seen, visible).length;
}
