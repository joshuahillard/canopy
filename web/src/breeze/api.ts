import { useCallback, useEffect, useState } from 'react';
import { call } from '../settings/ui';

export type Kind = 'task' | 'idea' | 'note' | 'question';
/** chat: the Canopy chat started from this item. card: the board file it was added to. */
export interface Item { kind: Kind; text: string; chat?: string; card?: string }
export interface Entry { id: string; at: string; seconds: number; tookMs: number; transcript: string; items: Item[] | null; sortError: string | null }
export interface BreezeStatus {
  os: 'windows' | 'mac' | 'other';
  engine: { ready: boolean };
  model: { name: string; size: number; ready: boolean; folder: string; download: { got: number; total: number; error: string | null } | null };
  mic: 'allowed' | 'blocked' | 'unknown';
  busy: boolean;
  entries: Entry[];
}

export const KIND_LABEL: Record<Kind, string> = { task: 'To-do', idea: 'Idea', note: 'Note', question: 'Question' };
export const KINDS: Kind[] = ['task', 'idea', 'note', 'question'];

/** Breeze state from the server. Polls while the model downloads or an entry is still sorting. */
export function useBreeze() {
  const [status, setStatus] = useState<BreezeStatus | null>(null);
  const [error, setError] = useState('');
  // mic=1 asks the server to read the OS mic switch again; plain polls reuse its last reading.
  const load = useCallback(async (freshMic = false) => {
    const r = await call<BreezeStatus>(freshMic ? 'api/breeze?mic=1' : 'api/breeze');
    if (r.ok && r.data) { setStatus(r.data); setError(''); } else setError(r.error ?? 'Could not reach the Canopy server');
  }, []);
  useEffect(() => { void load(true); }, [load]);
  const pending = !!status && ((!!status.model.download && !status.model.download.error) || status.entries.some((e) => e.items === null && !e.sortError));
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => void load(), 1000);
    return () => clearInterval(t);
  }, [pending, load]);

  const act = useCallback(async (url: string, method: string) => {
    const r = await call(url, method);
    if (!r.ok) setError(r.error ?? 'Request failed');
    await load();
    return r.ok;
  }, [load]);

  const upload = useCallback(async (wav: Blob) => {
    try {
      const r = await fetch('api/breeze/entries', { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: wav });
      const data = await r.json().catch(() => null);
      if (!r.ok) { setError(data?.error ?? `Transcription failed (${r.status})`); return null; }
      setError('');
      await load();
      return data as Entry;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Network error');
      return null;
    }
  }, [load]);

  return {
    status, error, setError, reload: load, upload,
    download: () => act('api/breeze/model', 'POST'),
    removeModel: () => act('api/breeze/model', 'DELETE'),
    remove: (id: string) => act(`api/breeze/entries/${id}`, 'DELETE'),
    resort: (id: string) => act(`api/breeze/entries/${id}/sort`, 'POST'),
    micSettings: () => act('api/breeze/mic-settings', 'POST'),
  };
}

export interface ChatPreview { id: string; missing?: boolean; title?: string | null; status?: string; messages?: { role: 'you' | 'agent'; text: string; ts: string }[] }

export const linkItem = (entry: string, n: number, patch: { chat?: string; card?: string }) => call<Item>(`api/breeze/entries/${entry}/items/${n}`, 'PATCH', patch);

/** Recent messages of the chats started from a recording. Polls every five seconds while one is working. */
export function useChatPreviews(ids: string[]) {
  const [chats, setChats] = useState<ChatPreview[]>([]);
  const key = ids.join(',');
  const load = useCallback(async () => {
    if (!key) { setChats([]); return; }
    const r = await call<{ chats: ChatPreview[] }>(`api/breeze/chats?ids=${encodeURIComponent(key)}`);
    if (r.ok && r.data) setChats(r.data.chats);
  }, [key]);
  useEffect(() => { void load(); }, [load]);
  const busy = chats.some((c) => c.status === 'running' || c.status === 'starting');
  useEffect(() => {
    if (!key) return;
    const t = setInterval(load, busy ? 2000 : 5000);
    return () => clearInterval(t);
  }, [key, busy, load]);
  return chats;
}

export const mb = (bytes: number) => `${Math.round(bytes / 1_000_000)} MB`;
export const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
