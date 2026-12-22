import { useSyncExternalStore } from 'react';
import { request } from '../request.ts';
import { createPollStore, type PollStore } from '../canopies/polled';
import type { NotifyList, NotifyStateOp } from './types.ts';

export const getNotifications = () => request<NotifyList>('/api/notify');

export const setNotifyState = (dedupeKey: string, op: NotifyStateOp, until?: string) =>
  request<{ ok: boolean }>('/api/notify/state', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dedupeKey, op, until }) });

type Snap = { list: NotifyList | null; error: string };
const empty: Snap = { list: null, error: '' };

// One list for the Inbox page and the sidebar badge, so an action on the page moves the badge in the same render.
const store: PollStore<Snap> = createPollStore<Snap>(
  (): Promise<{ ok: boolean; data: Snap }> => getNotifications().then((list) => ({ ok: true, data: { list, error: '' } }), (e: Error) => ({ ok: true, data: { list: store.get()?.list ?? null, error: e.message } })),
  30_000,
  { setInterval: (f, ms) => setInterval(f, ms), clearInterval: (t) => clearInterval(t as number) },
);

/** The merged list, polled once for every reader. `reload` fetches now, for after an action. */
export function useNotifications() {
  const s = useSyncExternalStore(store.subscribe, () => store.get() ?? empty, () => empty);
  return { list: s.list, error: s.error, reload: () => void store.reload() };
}
