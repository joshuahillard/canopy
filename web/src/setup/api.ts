// Setup and health fetchers, per the slice 5 contract (GET/PUT /api/setup, GET /api/setup/detect, GET /api/health).

export interface Machine { name: string; label: string; local: boolean; ip?: string; ssh?: string }
export interface SetupConfig {
  user: string;
  setupDone: boolean;
  localMachine: string;
  machines: Machine[];
  correctionsQueue: string | null;
  configPath: string;
}
export type SetupPatch = Partial<Pick<SetupConfig, 'user' | 'setupDone' | 'machines' | 'correctionsQueue'>> & { integrations?: Record<string, Record<string, string | number | boolean>> };

export type StorageId = 'icloud' | 'gdrive' | 'dropbox' | 'onedrive' | 'local';
export interface StorageApp { id: StorageId; label: string; path: string; found: boolean }
export type ChoiceId = 'obsidian' | 'folder' | StorageId;
export interface Choice { id: ChoiceId; path: string }
export interface ScaffoldResult {
  wrote: string[];
  vault: { path: string; boardsFolder: string; notesFolder: string; defaultBoard: string };
}

export type EngineId = 'claude' | 'codex' | 'cursor' | 'antigravity' | 'grok';
export interface Detect {
  hostname: string;
  user: string;
  engines: { id: EngineId; installed: boolean; version: string | null; path: string | null }[];
  vaults: { name: string; path: string }[];
  storage?: StorageApp[];
  preselect?: { id: string; path: string } | null;
  /** True while the local engine probe has not finished; engines may still show as not installed. */
  probing?: boolean;
}

export interface Health {
  now: string;
  server: { uptime: number; port: number; dataDir: string; configPath: string };
  machines: { name: string; label: string; local: boolean; lastEvent: string | null; lastEventName: string | null; events24h: number }[];
  unknownHosts: { name: string; lastEvent: string }[];
  problems?: HealthProblem[];
  ok?: { id: string; title: string }[];
}

export interface HealthProblem {
  id: string;
  severity: 'high' | 'medium' | 'low';
  title: string;
  where: string;
  evidence: string[];
  impact: string;
  fix: { text: string; command?: string; settings?: string; action?: { label: string; method: string; url: string; body?: unknown } };
}

import { request } from '../request.ts';

export const getSetup = (signal?: AbortSignal) => request<SetupConfig>('/api/setup', { signal });
export const putSetup = (patch: SetupPatch) =>
  request<SetupConfig>('/api/setup', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) });
export const getDetect = (signal?: AbortSignal) => request<Detect>('/api/setup/detect', { signal });
export const getHealth = (signal?: AbortSignal) => request<Health>('/api/health', { signal });

export const SAVE_LOCATION_ERROR = 'Could not save your location. Try again.';
/** The scaffold reply must name what was written and the linked vault; any other body is a failed save. */
export function checkScaffold(r: unknown): ScaffoldResult {
  const b = r as Partial<ScaffoldResult> | null;
  if (!Array.isArray(b?.wrote) || typeof b?.vault?.path !== 'string') throw new Error(SAVE_LOCATION_ERROR);
  return b as ScaffoldResult;
}
export const postScaffold = (choice: Choice) =>
  request<unknown>('/api/setup/scaffold', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ choice }) }).then(checkScaffold);
export const pickFolder = (start?: string) =>
  request<{ path: string | null }>('/api/fs/pick', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ start }) });
