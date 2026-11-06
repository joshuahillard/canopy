import { useSyncExternalStore } from 'react';

/** One sidebar project, from GET /api/projects. `id` is the machine's host name. */
export interface ServerProject {
  id: string; host: string; name: string; folder: string | null; color: string | null;
  logo: string | null; logoRev: number; pinned: boolean; archived: boolean; isLocal: boolean;
  folders?: Record<string, string>; monocode?: boolean;
}
export interface ProjectsView { local: string; imported: string | null; editor: 'code' | 'cursor' | null; projects: ServerProject[] }
export interface ProjectsState extends ProjectsView { loaded: boolean; available: boolean }

export const SWATCHES: Array<{ id: string; label: string; hex: string }> = [
  // MonoCode's project palette, in its order (TAB_GROUP_COLORS in monocode-ref).
  { id: 'gray', label: 'Gray', hex: 'hsl(210 8% 58%)' },
  { id: 'blue', label: 'Blue', hex: 'hsl(211 92% 62%)' },
  { id: 'coral', label: 'Coral', hex: 'hsl(12 80% 58%)' },
  { id: 'yellow', label: 'Yellow', hex: 'hsl(45 90% 55%)' },
  { id: 'green', label: 'Green', hex: 'hsl(142 55% 50%)' },
  { id: 'pink', label: 'Pink', hex: 'hsl(330 70% 62%)' },
  { id: 'purple', label: 'Purple', hex: 'hsl(280 55% 62%)' },
  { id: 'teal', label: 'Teal', hex: 'hsl(175 55% 48%)' },
  { id: 'orange', label: 'Orange', hex: 'hsl(25 85% 58%)' },
];

/** The CSS color for a stored swatch name or #rrggbb value, or null for the default. */
export const colorOf = (c: string | null): string | null => (c ? SWATCHES.find((s) => s.id === c)?.hex ?? c : null);

const listeners = new Set<() => void>();
let state: ProjectsState = { local: '', imported: null, editor: null, projects: [], loaded: false, available: false };
let loading: Promise<void> | null = null;

const emit = () => listeners.forEach((fn) => fn());

const RETRY_MS = 5_000;

/** A failed load is asked again after RETRY_MS, so a server restart at startup does not leave the list empty. */
export function load(): Promise<void> {
  return loading = fetch('api/projects')
    .then(async (r) => {
      if (!r.ok) throw new Error(`Projects: ${r.status}`);
      state = { ...(await r.json() as ProjectsView), loaded: true, available: true };
    })
    .catch(() => {
      state = { ...state, loaded: true };
      loading = null;
      setTimeout(() => { if (!loading) void load(); }, RETRY_MS);
    })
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
/** Creates a project and returns it; the server checks the folder, so a bad path rejects with its message. */
export async function createProject(body: { name: string; host: string; folder: string; color: string | null }): Promise<ServerProject> {
  const r = await fetch('api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? `Request failed: ${r.status}`);
  const known = new Set(state.projects.map((p) => p.id));
  state = { ...(await r.json() as ProjectsView), loaded: true, available: true };
  emit();
  return state.projects.find((p) => !known.has(p.id))!;
}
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
