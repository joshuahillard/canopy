import { useEffect, useSyncExternalStore } from 'react';
import { useProjects } from '../projects/projects';
import { accountOf } from './accountOf.ts';
import type { ChatAccount } from './accountOf.ts';

export { accountOf };
export type { ChatAccount };

export interface Account extends ChatAccount { open: number; blocked: number; updated: string | null }

interface Snap { accounts: Account[]; loaded: boolean; workspace: boolean }
let snap: Snap = { accounts: [], loaded: false, workspace: false };
let fetched = '';
const listeners = new Set<() => void>();

async function run(list: string[], key: string) {
  const answers = await Promise.all(list.map((f) => fetch(`api/projects/foreman-accounts?folder=${encodeURIComponent(f)}`)
    .then((r) => (r.ok ? r.json() : null)).catch(() => null)));
  if (key !== fetched) return; // a newer project list started its own discovery
  const seen = new Set<string>();
  const accounts = answers.flatMap((a) => (a?.workspace ? a.accounts as Account[] : [])).filter((a) => !seen.has(a.folder) && !!seen.add(a.folder));
  snap = { accounts, loaded: true, workspace: answers.some((a) => a?.workspace) };
  listeners.forEach((fn) => fn());
}

function sync(list: string[]) {
  const key = list.join('\n');
  if (key === fetched) return;
  fetched = key;
  void run(list, key);
}

function useSnap(): Snap {
  const { projects, loaded } = useProjects();
  const list = projects.filter((p) => p.isLocal && !p.archived && p.folder).map((p) => p.folder as string);
  const key = list.join('\n');
  useEffect(() => { if (loaded) sync(list); }, [key, loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => snap);
}

export function useAccounts(): { accounts: Account[]; loaded: boolean } {
  const { accounts, loaded } = useSnap();
  return { accounts, loaded };
}

export function useAccountOf(): (cwd?: string | null) => ChatAccount | null {
  const { accounts } = useSnap();
  return (cwd) => accountOf(accounts, cwd);
}

/** Count of accounts for the sidebar Customers badge, or null when no Foreman workspace is registered. */
export function useAccountCount(): number | null {
  const s = useSnap();
  return s.workspace ? s.accounts.length : null;
}
