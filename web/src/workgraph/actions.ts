import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { request } from '../request';
import type { AttnInfo, GraphModel } from './model';
import { obsidianUri } from './nav';

const LINK_CAP = 8;
const COPIED_MS = 1600;
const STATUS_MS = 4000;

export interface NoteStatus { text: string; error: boolean }

/** The attention record for note i, when it is flagged and not snoozed. */
export const attnOf = (m: GraphModel, i: number): AttnInfo | undefined => m.attn.get(i);

/** Whole days since an ISO date or epoch ms, null when unreadable. */
export function ageDays(since: string | number, now = Date.now()): number | null {
  const t = typeof since === 'number' ? since : Date.parse(since);
  return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / 86_400_000)) : null;
}

export function ageLabel(since: string | number, now = Date.now()): string {
  const d = ageDays(since, now);
  return d == null ? '' : d === 0 ? 'today' : d === 1 ? '1 day' : `${d} days`;
}

/** Local YYYY-MM-DD, `days` from now. */
export function untilDate(days: number, now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Chat prompt for one note: path, title, kind, a few link titles and the flag, never the note body. */
export function askPrompt(m: GraphModel, i: number): string {
  const n = m.nodes[i];
  const ids = [...new Set([...(m.out[i] ?? []), ...(m.inn[i] ?? [])])];
  const titles = ids.slice(0, LINK_CAP).map((j) => m.nodes[j].title);
  const links = titles.length ? titles.join(', ') + (ids.length > LINK_CAP ? `, +${ids.length - LINK_CAP} more` : '') : 'none';
  const a = attnOf(m, i);
  return [`Note: ${n.path}`, `Title: ${n.title}`, `Kind: ${n.kind}`, `Links: ${links}`, ...(a ? [`Attention: ${a.why}`] : []), '', 'What should I do about this note?'].join('\n');
}

export interface NoteActions {
  open(path: string): void;
  reveal(path: string): Promise<void>;
  copyLink(path: string): Promise<void>;
  ask(path: string): void;
  snooze(path: string, days: number): Promise<void>;
  /** Path whose link was just copied. */
  copied: string | null;
  status: NoteStatus | null;
}

export function useNoteActions(model: GraphModel, refetch: () => void): NoteActions {
  const [copied, setCopied] = useState<string | null>(null);
  const [status, setStatus] = useState<NoteStatus | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const later = (fn: () => void, ms: number) => { timers.current.push(setTimeout(fn, ms)); };
  const index = useMemo(() => new Map(model.nodes.map((n, i) => [n.path, i])), [model]);
  const fail = (e: unknown, fallback: string) => {
    setStatus({ text: e instanceof Error && e.message ? e.message : fallback, error: true });
    later(() => setStatus(null), STATUS_MS);
  };
  const post = (url: string, body: object) => request<unknown>(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  // window.open with noopener (required by security-web.test) always returns null, so the custom-scheme URL goes through location.href.
  const open = useCallback((path: string) => { location.href = obsidianUri(model.vault, path); }, [model]);
  const reveal = async (path: string) => { try { await post('api/workgraph/reveal', { path }); } catch (e) { fail(e, 'Could not reveal the note'); } };
  const copyLink = async (path: string) => {
    try {
      await navigator.clipboard.writeText(obsidianUri(model.vault, path));
      setCopied(path);
      later(() => setCopied((c) => (c === path ? null : c)), COPIED_MS);
    } catch (e) { fail(e, 'Could not copy the link'); }
  };
  const ask = (path: string) => {
    const i = index.get(path);
    if (i != null) window.dispatchEvent(new CustomEvent('canopy:new-chat', { detail: { prompt: askPrompt(model, i) } }));
  };
  const snooze = async (path: string, days: number) => {
    try { await post('api/workgraph/snooze', { path, until: untilDate(days) }); refetch(); } catch (e) { fail(e, 'Could not snooze the note'); }
  };
  return { open, reveal, copyLink, ask, snooze, copied, status };
}
