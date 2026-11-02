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
export type SetupPatch = Partial<Pick<SetupConfig, 'user' | 'setupDone' | 'machines' | 'correctionsQueue'>>;

export type EngineId = 'claude' | 'codex' | 'cursor' | 'grok';
export interface Detect {
  hostname: string;
  user: string;
  engines: { id: EngineId; installed: boolean; version: string | null; path: string | null }[];
  hooks: { installed: boolean; url: string | null; settingsPath: string };
  vaults: { name: string; path: string }[];
  /** True while the local engine probe has not finished; engines may still show as not installed. */
  probing?: boolean;
}

export interface Health {
  now: string;
  server: { uptime: number; port: number; dataDir: string; configPath: string };
  hooks: { installed: boolean; url: string | null };
  machines: { name: string; label: string; local: boolean; lastEvent: string | null; lastEventName: string | null; events24h: number }[];
  unknownHosts: { name: string; lastEvent: string }[];
}

export const HOOK_INSTALL_COMMAND = 'python -I tools/install_hooks.py';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string }).error ?? `Request failed (${r.status})`);
  return body as T;
}

export const getSetup = (signal?: AbortSignal) => request<SetupConfig>('/api/setup', { signal });
export const putSetup = (patch: SetupPatch) =>
  request<SetupConfig>('/api/setup', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) });
export const getDetect = (signal?: AbortSignal) => request<Detect>('/api/setup/detect', { signal });
export const getHealth = (signal?: AbortSignal) => request<Health>('/api/health', { signal });
