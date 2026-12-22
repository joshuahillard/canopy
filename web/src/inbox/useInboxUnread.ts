import { useEffect } from 'react';
import { fetchInboxItems, inboxConnectors, useConnectors } from '../connectors/api';
import { seedInboxSeen } from '../connectors/inboxSeen';
import type { InboxProvider } from '../connectors/inboxModel';

/** Keeps GitHub and Linear seen state seeded for their tabs. The Inbox badge counts the Attention tab, not these items. */
export function useInboxUnread(): void {
  const { list } = useConnectors();
  const key = [...['github', 'linear'], ...inboxConnectors(list).map((c) => c.id)].filter((p) => list?.find((c) => c.id === p)?.status.signedIn).join(',');

  useEffect(() => {
    if (!key) return;
    const providers = key.split(',') as InboxProvider[];
    let stale = false;
    const load = async () => {
      const loaded: InboxProvider[] = [];
      const results = await Promise.all(providers.map(async (p) => {
        try { const r = await fetchInboxItems(p, { state: 'open', mine: false }); loaded.push(p); return r; } catch { return []; }
      }));
      if (!stale) void seedInboxSeen(results.flat(), loaded);
    };
    void load();
    return () => { stale = true; };
  }, [key]);
}
