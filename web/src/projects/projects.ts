import { useSyncExternalStore } from 'react';

/** One sidebar project, from GET /api/projects. `id` is the machine's host name. */
export interface ServerProject {
  id: string; host: string; name: string; folder: string | null; color: string | null;
  logo: string | null; logoRev: number; pinned: boolean; archived: boolean; isLocal: boolean;
  folders?: Record<string, string>; monocode?: boolean;
  /** A named topic: chats whose title, first ask or topic text has a keyword land here. */
  topic?: { keywords: string[] };
}
export interface ProjectsView { local: string; imported: string | null; editor: 'code' | 'cursor' | null; projects: ServerProject[] }
export interface ProjectsState extends ProjectsView { loaded: boolean; available: boolean }

/** The page key of a project with no folder. */
export const topicKey = (id: string) => `topic:${id}`;
export const isTopicKey = (key: string) => key.startsWith('topic:');

export const SWATCHES: Array<{ id: string; label: string; hex: string }> = [
  // Canopy's project palette, gray first, then around the color wheel.
  { id: 'gray', label: 'Gray', hex: 'hsl(215 10% 62%)' },
  { id: 'coral', label: 'Coral', hex: 'hsl(8 75% 62%)' },
  { id: 'orange', label: 'Orange', hex: 'hsl(28 80% 60%)' },
  { id: 'yellow', label: 'Yellow', hex: 'hsl(48 85% 58%)' },
  { id: 'green', label: 'Green', hex: 'hsl(135 45% 52%)' },
  { id: 'teal', label: 'Teal', hex: 'hsl(180 50% 46%)' },
  { id: 'blue', label: 'Blue', hex: 'hsl(205 85% 60%)' },
  { id: 'purple', label: 'Purple', hex: 'hsl(268 55% 66%)' },
  { id: 'pink', label: 'Pink', hex: 'hsl(338 65% 66%)' },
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
export type ProjectField = 'name' | 'host' | 'folder' | 'color' | 'topic';

export class CreateProjectError extends Error {
  field: ProjectField;
  constructor(message: string, field: ProjectField) {
    super(message);
    this.field = field;
  }
}

function projectFieldFromError(message: string): ProjectField {
  if (message.startsWith('host ')) return 'host';
  if (message.startsWith('folder ')) return 'folder';
  if (message.startsWith('color ')) return 'color';
  if (message.startsWith('topic ')) return 'topic';
  return 'name';
}

/** Creates a project and returns it; the server checks the folder when one is given, so a bad path rejects with its message. */
export async function createProject(body: { name: string; host: string; folder?: string; color: string | null; topic?: { keywords: string[] } }): Promise<ServerProject> {
  const r = await fetch('api/projects', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) {
    const message = ((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? `Request failed: ${r.status}`;
    throw new CreateProjectError(message, projectFieldFromError(message));
  }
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
