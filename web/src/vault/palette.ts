import { useEffect, useState } from 'react';
import { obsidianUrl, useVault } from './store.ts';

export type VaultHit = { path: string; title: string; snippet: string; href: string };

/** Vault note search for the command palette, debounced 150 ms; stale requests are aborted. */
export function useVaultSearch(query: string, open: boolean): VaultHit[] {
  const vault = useVault();
  const [hits, setHits] = useState<VaultHit[]>([]);
  const q = query.trim();
  const active = open && !!vault.name && q.length >= 2;
  useEffect(() => {
    if (!active) { setHits([]); return; }
    const ctl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const r = await fetch(`/api/vault/search?q=${encodeURIComponent(q)}&limit=20`, { signal: ctl.signal });
        if (!r.ok) { setHits([]); return; }
        const { results = [] } = await r.json() as { results?: { path: string; title: string; snippet: string }[] };
        setHits(results.map((x) => ({ path: x.path, title: x.title, snippet: x.snippet, href: obsidianUrl(vault, x.path) ?? '' })));
      } catch { /* aborted or offline */ }
    }, 150);
    return () => { clearTimeout(timer); ctl.abort(); };
  }, [active, q, vault.name]);
  return active ? hits : [];
}
