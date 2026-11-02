import { useEffect, useMemo, useState } from 'react';
import { obsidianUrl, saveVault, useKnownVaults, useVault, vaultState, type VaultState } from './store.ts';
import { openBoard } from '../board/route';
import { tagSameNames } from './folders.ts';

export type VaultHit = { path: string; title: string; snippet: string; href: string; run?: () => void; group?: 'Cards'; kanban?: boolean };
type CardResult = { path: string; board: string; list: string; listIndex: number; cardIndex: number; text: string; title: string };

const WORDS = ['note', 'notes', 'vault', 'obsidian'];
const openSettings = () => window.dispatchEvent(new CustomEvent('canopy:open-settings', { detail: 'vault' }));
/** Shown in the Notes group when no vault is linked and the query asks for notes: links the detected vault, else opens Settings. */
export function linkHint(state: VaultState): VaultHit {
  if (state.kind === 'detected') {
    const { path, name } = state.detected;
    return { path: '', title: `Link ${name} to search notes`, snippet: state.label, href: '', run: () => { void saveVault({ path }).catch(openSettings); } };
  }
  return { path: '', title: state.kind === 'none' ? 'Link an Obsidian vault to search notes' : state.label, snippet: 'Opens Settings, Obsidian vault', href: '', run: openSettings };
}
const asksForNotes = (q: string) => q.toLowerCase().split(/\s+/).some((t) => t.length >= 3 && WORDS.some((w) => w.startsWith(t)));

/** Vault note and Kanban card search for the command palette, debounced 150 ms; stale requests are aborted.
 * The palette shows 8 vault rows, so notes leave room for up to 4 cards. */
export function useVaultSearch(query: string, open: boolean): VaultHit[] {
  const vault = useVault();
  const state = vaultState(vault, useKnownVaults(open));
  const [found, setFound] = useState<{ q: string; hits: VaultHit[] }>({ q: '', hits: [] });
  const q = query.trim();
  const active = open && state.kind === 'linked' && q.length >= 2;
  useEffect(() => {
    if (!active) { setFound({ q: '', hits: [] }); return; }
    const ctl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const get = async <T>(api: string) => {
          const r = await fetch(`/api/${api}/search?q=${encodeURIComponent(q)}&limit=20`, { signal: ctl.signal });
          return r.ok ? ((await r.json()) as { results?: T[] }).results ?? [] : [];
        };
        const [notes, cards] = await Promise.all([get<{ path: string; title: string; snippet: string; kanban?: boolean }>('vault'), get<CardResult>('boards')]);
        const cardHits = tagSameNames(cards, (x) => x.board, (x, where) => ({ ...x, board: where })).slice(0, 4).map((x): VaultHit => ({
          path: x.path, title: x.title, snippet: `${x.board} · ${x.list}`, href: '', group: 'Cards',
          run: () => openBoard(x.path, { list: x.listIndex, card: x.cardIndex, text: x.text }),
        }));
        // A Kanban board note opens the board in Canopy; other notes open in Obsidian.
        const noteHits = tagSameNames(notes, (x) => x.title, (x, where) => ({ ...x, snippet: x.snippet ? `${where} · ${x.snippet}` : where })).slice(0, 8 - cardHits.length).map((x): VaultHit => ({
          path: x.path, title: x.title, snippet: x.snippet, href: obsidianUrl(vault, x.path) ?? '',
          ...(x.kanban && { kanban: true, run: () => openBoard(x.path) }),
        }));
        setFound({ q, hits: [...noteHits, ...cardHits] });
      } catch { if (!ctl.signal.aborted) setFound({ q, hits: [] }); }
    }, 150);
    return () => { clearTimeout(timer); ctl.abort(); };
  }, [active, q, vault.name]);
  // While the next search runs, keep only earlier rows that still name every term, so Enter never opens a stale card.
  const current = useMemo(() => {
    if (found.q === q) return found.hits;
    const terms = q.toLowerCase().split(/\s+/);
    return found.hits.filter((h) => terms.every((t) => `${h.title} ${h.snippet}`.toLowerCase().includes(t)));
  }, [found, q]);
  if (open && state.kind !== 'linked' && asksForNotes(q)) return [linkHint(state)];
  return active ? current : [];
}
