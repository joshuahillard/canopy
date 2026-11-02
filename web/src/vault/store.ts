import { useSyncExternalStore } from 'react';

/** Server vault config, GET and PUT /api/vault. Paths inside the vault use forward slashes. */
export interface VaultConfig {
  path: string | null;
  name: string | null;
  ok: boolean;
  boardsFolder: string;
  notesFolder: string;
  defaultBoard: string | null;
  error?: string;
}

const EMPTY: VaultConfig = { path: null, name: null, ok: false, boardsFolder: 'Canopy/Boards', notesFolder: 'Canopy/Chats', defaultBoard: null };
let current = EMPTY;
let requested = false;
const subs = new Set<() => void>();
const set = (v: VaultConfig) => { current = v; subs.forEach((f) => f()); };

export async function loadVault(): Promise<VaultConfig> {
  const r = await fetch('/api/vault');
  if (r.ok) set(await r.json());
  return current;
}

export async function saveVault(patch: Partial<Pick<VaultConfig, 'path' | 'boardsFolder' | 'notesFolder' | 'defaultBoard'>>): Promise<VaultConfig> {
  const r = await fetch('/api/vault', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `Vault save failed (${r.status})`);
  set(body);
  return body;
}

const subscribe = (f: () => void) => {
  subs.add(f);
  if (!requested) { requested = true; void loadVault().catch(() => {}); }
  return () => subs.delete(f);
};

export function useVault(): VaultConfig {
  return useSyncExternalStore(subscribe, () => current);
}

/** obsidian://open link for a vault-relative file path, or null when no vault is linked. */
export function obsidianUrl(vault: Pick<VaultConfig, 'name'>, file: string): string | null {
  if (!vault.name) return null;
  return `obsidian://open?vault=${encodeURIComponent(vault.name)}&file=${encodeURIComponent(file.replace(/\.md$/i, ''))}`;
}
