import { useSyncExternalStore } from 'react';
import { createPollStore, type PollStore } from '../canopies/polled';
import { isNewer } from './logic';

/** Fired by the nav footer's update icon so the update card shows again after a dismissal. */
export const UPDATE_OPEN_EVENT = 'canopy:update-open';
const CHECK_MS = 10 * 60 * 1000;

export interface AppUpdateDoc { version: string; notes?: string }
type Offer = { doc: AppUpdateDoc | null; needsSignIn: boolean };
const NONE: Offer = { doc: null, needsSignIn: false };
const NO_SUB = () => () => {};

async function offer(current: string): Promise<Offer> {
  const d = await fetch('api/shell-update/latest.json').then(r => (r.status === 200 ? r.json() : null)).catch(() => null);
  if (typeof d?.version === 'string' && isNewer(d.version, current)) return { doc: d, needsSignIn: false };
  const st = await fetch('api/shell-update/status').then(r => (r.ok ? r.json() : null)).catch(() => null);
  return { doc: null, needsSignIn: st?.state === 'needs-sign-in' };
}

// One poll for the whole app, shared by the update card and the nav footer.
let store: PollStore<Offer> | null = null;
const storeFor = (current: string) => store ??= createPollStore(async () => ({ ok: true, data: await offer(current) }), CHECK_MS, {
  setInterval: (f, ms) => setInterval(f, ms),
  clearInterval: (t) => clearInterval(t as ReturnType<typeof setInterval>),
  on: (f) => { addEventListener('focus', f); return () => removeEventListener('focus', f); },
});

/** The newer shell version on offer, or the need to sign in to GitHub to see one. */
export function useAppUpdate(version: string | null) {
  const s = version ? storeFor(version) : null;
  const snap = useSyncExternalStore(s ? s.subscribe : NO_SUB, () => s?.get() ?? NONE);
  return { ...snap, recheck: () => void s?.reload() };
}
