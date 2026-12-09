import { useEffect, useState } from 'react';
import { request } from '../request.ts';
import type { NotifyList, NotifyStateOp } from './types.ts';

export const getNotifications = (signal?: AbortSignal) => request<NotifyList>('/api/notify', { signal });

export const setNotifyState = (dedupeKey: string, op: NotifyStateOp, until?: string) =>
  request<{ ok: boolean }>('/api/notify/state', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dedupeKey, op, until }) });

const EVERY = 30_000;

/** The merged list, polled. `reload` fetches now, for after an action. */
export function useNotifications() {
  const [list, setList] = useState<NotifyList | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    const load = () => getNotifications(ctl.signal).then((l) => { setList(l); setError(''); }, (e: Error) => { if (!ctl.signal.aborted) setError(e.message); });
    void load();
    const t = setInterval(() => void load(), EVERY);
    return () => { ctl.abort(); clearInterval(t); };
  }, [tick]);
  return { list, error, reload: () => setTick((n) => n + 1) };
}
