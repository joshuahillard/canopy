import { useEffect, useSyncExternalStore } from 'react';

export interface AutoColumn { title: string; statuses: ('waiting' | 'working' | 'idle' | 'stale' | 'ended' | 'done')[]; done: boolean }
/** Auto boards, server/autoBoards.mjs. */
export interface AutoBoards {
  enabled: boolean;
  groupBy: 'project' | 'machine' | 'model' | 'single';
  folder: string;
  columns: AutoColumn[];
  follow: 'status' | 'manual';
  days: number;
  tags: { machine: boolean; model: boolean; branch: boolean };
  hideTrivial: boolean;
  hideScheduled: boolean;
  skipProjects: string[];
}

/** Server vault config, GET and PUT /api/vault. Paths inside the vault use forward slashes. */
export interface VaultConfig {
  path: string | null;
  name: string | null;
  ok: boolean;
  boardsFolder: string;
  notesFolder: string;
  defaultBoard: string | null;
  autoBoards?: AutoBoards;
  error?: string;
}

const EMPTY: VaultConfig = { path: null, name: null, ok: false, boardsFolder: 'Canopy/Boards', notesFolder: 'Canopy/Chats', defaultBoard: null };
let current = EMPTY;
let requested = false;
const subs = new Set<() => void>();
const set = (v: VaultConfig) => { current = v; subs.forEach((f) => f()); };

export async function loadVault(): Promise<VaultConfig> {
  const r = await fetch('/api/vault');
  if (!r.ok) throw new Error(`Could not read the vault settings (${r.status})`);
  set(await r.json());
  return current;
}

const RETRY_MS = 5_000;
/** A failed load asks again while something still shows the vault, so a server restart does not read as no vault. */
const request = () => {
  requested = true;
  loadVault().catch(() => {
    requested = false;
    setTimeout(() => { if (subs.size && !requested) request(); }, RETRY_MS);
  });
};

export async function saveVault(patch: Partial<Pick<VaultConfig, 'path' | 'boardsFolder' | 'notesFolder' | 'defaultBoard'>> & { autoBoards?: Partial<AutoBoards> }): Promise<VaultConfig> {
  const r = await fetch('/api/vault', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ?? `Vault save failed (${r.status})`);
  set(body);
  return body;
}

export const subscribeVault = (f: () => void) => {
  subs.add(f);
  if (!requested) request();
  return () => { subs.delete(f); };
};

export function useVault(): VaultConfig {
  return useSyncExternalStore(subscribeVault, () => current);
}

/** A vault Obsidian knows on this PC, from GET /api/vault/known. */
export interface KnownVault { path: string; name: string; open: boolean }
/** null while looking, 'error' when the lookup failed. */
export type Known = KnownVault[] | null | 'error';

let known: Known = null;
let inflight: Promise<Known> | null = null;
const knownSubs = new Set<() => void>();
const setKnown = (k: Known) => { known = k; knownSubs.forEach((f) => f()); };

/** Looks up detected vaults again. Concurrent calls share one request. A list already shown stays up while
 * the lookup runs and when it fails; 'error' only replaces a missing list. */
export function loadKnown(): Promise<Known> {
  if (inflight) return inflight;
  if (known === 'error') setKnown(null);
  inflight = (async () => {
    try {
      const r = await fetch('/api/vault/known');
      if (!r.ok) throw new Error(String(r.status));
      setKnown(((await r.json()) as { vaults?: KnownVault[] }).vaults ?? []);
    } catch { if (!Array.isArray(known)) setKnown('error'); }
    inflight = null;
    return known;
  })();
  return inflight;
}

const subscribeKnown = (f: () => void) => { knownSubs.add(f); return () => { knownSubs.delete(f); }; };

/** Shared detected-vault list. Each surface revalidates when it mounts, or when `active` turns true. */
export function useKnownVaults(active = true): Known {
  useEffect(() => { if (active) void loadKnown(); }, [active]);
  return useSyncExternalStore(subscribeKnown, () => known);
}

export const samePath = (a: string | null, b: string) => (a ?? '').replace(/\\/g, '/').toLowerCase() === b.replace(/\\/g, '/').toLowerCase();

export type VaultState =
  | { kind: 'linked'; label: string }
  | { kind: 'unreachable'; label: string }
  | { kind: 'detected'; label: string; detected: KnownVault }
  | { kind: 'none'; label: string };

/** One status line for Settings, the Board and the palette. A detected vault is only a suggestion until it is linked;
 * the one open in Obsidian is suggested first. */
export function vaultState(vault: Pick<VaultConfig, 'path' | 'name' | 'ok'>, list: Known): VaultState {
  if (vault.path && vault.ok) return { kind: 'linked', label: `Linked to ${vault.name}` };
  if (vault.path) return { kind: 'unreachable', label: `${vault.name ?? 'The vault'} is not reachable` };
  const detected = Array.isArray(list) ? list.find((k) => k.open) ?? list[0] : undefined;
  if (detected) return { kind: 'detected', label: `${detected.name} detected, not linked`, detected };
  return { kind: 'none', label: 'No vault linked' };
}

/** obsidian://open link for a vault-relative file path, or null when no vault is linked. */
export function obsidianUrl(vault: Pick<VaultConfig, 'name'>, file: string): string | null {
  if (!vault.name) return null;
  return `obsidian://open?vault=${encodeURIComponent(vault.name)}&file=${encodeURIComponent(file.replace(/\.md$/i, ''))}`;
}
