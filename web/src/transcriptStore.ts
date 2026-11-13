import { useSyncExternalStore } from 'react';
import type { ChatItem, PendingPermission } from './useSession';

export interface Store {
  loading: boolean;
  hasEarlier: boolean;
  loadingEarlier: boolean;
  items: ChatItem[];
  pending: PendingPermission | null;
  busy: boolean;
  ended: boolean;
  queue: import('./sessionQueue').QueuedMessage[];
  error: string | null;
  connected: boolean;
}

const transcriptStores = new Map<string, Store>();
const transcriptListeners = new Set<() => void>();
export function publishTranscript(id: string, snapshot: Store) {
  transcriptStores.set(id, snapshot);
  for (const listener of transcriptListeners) listener();
}
export function notifyTranscriptListeners() {
  for (const listener of transcriptListeners) listener();
}
export const subscribeTranscript = (listener: () => void) => {
  transcriptListeners.add(listener);
  return () => { transcriptListeners.delete(listener); };
};

export const TRANSCRIPT_EMPTY: Store = { loading: false, hasEarlier: false, loadingEarlier: false, items: [], pending: null, busy: false, ended: false, queue: [], error: null, connected: false };

/** The panel observes the chat's replay without opening a second session socket. */
export function useSessionTranscript(id: string | null) {
  return useSyncExternalStore(subscribeTranscript, () => id ? transcriptStores.get(id) ?? TRANSCRIPT_EMPTY : TRANSCRIPT_EMPTY);
}

export function clearTranscriptStore(id: string) {
  transcriptStores.delete(id);
  for (const listener of transcriptListeners) listener();
}
