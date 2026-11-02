import { useSyncExternalStore } from 'react';

/** One sidebar project, from GET /api/projects. `id` is the machine's host name. */
export interface ServerProject {
  id: string; host: string; name: string; folder: string | null; color: string | null;
  logo: string | null; logoRev: number; pinned: boolean; archived: boolean; isLocal: boolean;
}
export interface ProjectsView { local: string; imported: string | null; editor: 'code' | 'cursor' | null; projects: ServerProject[] }
export interface ProjectsState extends ProjectsView { loaded: boolean; available: boolean }

export const SWATCHES: Array<{ id: string; label: string; hex: string }> = [
  { id: 'gray', label: 'Gray', hex: '#8b919b' },
  { id: 'blue', label: 'Blue', hex: '#5b9be6' },
  { id: 'orange', label: 'Orange', hex: '#e8873f' },
  { id: 'yellow', label: 'Yellow', hex: '#e2b93b' },
  { id: 'green', label: 'Green', hex: '#4fb37f' },
  { id: 'pink', label: 'Pink', hex: '#e06ba3' },
  { id: 'purple', label: 'Purple', hex: '#a07be6' },
  { id: 'teal', label: 'Teal', hex: '#2fb6b0' },
  { id: 'red', label: 'Red', hex: '#e4645f' },
];

/** The CSS color for a stored swatch name or #rrggbb value, or null for the default. */
export const colorOf = (c: string | null): string | null => (c ? SWATCHES.find((s) => s.id === c)?.hex ?? c : null);

const listeners = new Set<() => void>();
let state: ProjectsState = { local: '', imported: null, editor: null, projects: [], loaded: false, available: false };
let loading: Promise<void> | null = null;

const emit = () => listeners.forEach((fn) => fn());

export function load(): Promise<void> {
  return loading = fetch('api/projects')
    .then(async (r) => {
      if (!r.ok) throw new Error(`Projects: ${r.status}`);
      state = { ...(await r.json() as ProjectsView), loaded: true, available: true };
    })
    .catch(() => { state = { ...state, loaded: true }; })
    .then(emit);
}

async function send(path: string, init: RequestInit): Promise<void> {
  const r = await fetch(path, init);
  if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? `Request failed: ${r.status}`);
  if (init.method === 'PUT') { state = { ...(await r.json() as ProjectsView), loaded: true, available: true }; emit(); }
}

const enc = encodeURIComponent;

export const patchProject = (id: string, patch: Record<string, unknown>) =>
  send('api/projects', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, ...patch }) });
export const uploadLogo = (id: string, file: Blob) => send(`api/projects/${enc(id)}/logo`, { method: 'PUT', body: file });
export const reveal = (id: string) => send(`api/projects/${enc(id)}/reveal`, { method: 'POST' });
export const openInEditor = (id: string) => send(`api/projects/${enc(id)}/editor`, { method: 'POST' });
export const logoUrl = (p: ServerProject) => `api/projects/${enc(p.id)}/logo?v=${p.logoRev}`;

function subscribe(fn: () => void) {
  listeners.add(fn);
  if (!loading) void load();
  return () => { listeners.delete(fn); };
}

export function useProjects(): ProjectsState {
  return useSyncExternalStore(subscribe, () => state);
}
