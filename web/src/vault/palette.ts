import { useEffect, useState } from 'react';
import { obsidianUrl, useVault } from './store.ts';
import { openBoard } from '../board/route';

export type VaultHit = { path: string; title: string; snippet: string; href: string; run?: () => void; group?: 'Cards' };
type CardResult = { path: string; board: string; list: string; listIndex: number; cardIndex: number; title: string };

const WORDS = ['note', 'notes', 'vault', 'obsidian'];
/** Shown in the Notes group when no vault is linked and the query asks for notes. */
const LINK_HINT: VaultHit = {
  path: '', title: 'Link an Obsidian vault to search notes', snippet: 'Opens Settings, Obsidian vault', href: '',
  run: () => window.dispatchEvent(new CustomEvent('canopy:open-settings', { detail: 'vault' })),
};
const asksForNotes = (q: string) => q.toLowerCase().split(/\s+/).some((t) => t.length >= 3 && WORDS.some((w) => w.startsWith(t)));

/** Vault note and Kanban card search for the command palette, debounced 150 ms; stale requests are aborted.
 * The palette shows 8 vault rows, so notes leave room for up to 4 cards. */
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
        const get = async <T>(api: string) => {
          const r = await fetch(`/api/${api}/search?q=${encodeURIComponent(q)}&limit=20`, { signal: ctl.signal });
          return r.ok ? ((await r.json()) as { results?: T[] }).results ?? [] : [];
        };
        const [notes, cards] = await Promise.all([get<{ path: string; title: string; snippet: string }>('vault'), get<CardResult>('boards')]);
        const cardHits = cards.slice(0, 4).map((x): VaultHit => ({
          path: x.path, title: x.title, snippet: `${x.board} · ${x.list}`, href: '', group: 'Cards',
          run: () => openBoard(x.path, { list: x.listIndex, card: x.cardIndex }),
        }));
        const noteHits = notes.slice(0, 8 - cardHits.length).map((x) => ({ path: x.path, title: x.title, snippet: x.snippet, href: obsidianUrl(vault, x.path) ?? '' }));
        setHits([...noteHits, ...cardHits]);
      } catch { /* aborted or offline */ }
    }, 150);
    return () => { clearTimeout(timer); ctl.abort(); };
  }, [active, q, vault.name]);
  if (open && !vault.name && asksForNotes(q)) return [LINK_HINT];
  return active ? hits : [];
}
