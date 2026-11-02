import { useSyncExternalStore } from 'react';

/** A saved prompt. Its name is the slash command that inserts it. */
export interface SavedPrompt { id: string; name: string; body: string }

const KEY = 'canopy.prompts';
const SEED: SavedPrompt[] = [
  { id: 'seed-review', name: 'review', body: 'Review the changes on this branch for bugs. List each finding with file:line, the failure it causes and a fix. Do not edit files.' },
  { id: 'seed-tests', name: 'tests', body: 'Run the tests, lint and type checks. Paste the summary lines and fix anything that fails.' },
  { id: 'seed-handoff', name: 'handoff', body: 'Write a short handoff: what changed, what was verified and how, what is still open, and the next step.' },
  { id: 'seed-explain', name: 'explain', body: 'Explain what this code does in plain sentences for someone new to the repo. Name the files you read.' },
];

const listeners = new Set<() => void>();

function read(): SavedPrompt[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return SEED;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((p) => p && typeof p.name === 'string' && typeof p.body === 'string' && typeof p.id === 'string') : SEED;
  } catch { return SEED; }
}

let prompts: SavedPrompt[] = typeof localStorage === 'undefined' ? SEED : read();

if (typeof window !== 'undefined') window.addEventListener('storage', (e) => {
  if (e.key !== KEY) return;
  prompts = read();
  for (const l of listeners) l();
});

export const usePrompts = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => prompts);

/** Save first, then publish, so a full storage quota leaves the list unchanged. */
function publish(next: SavedPrompt[]): string | null {
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { return 'Could not save. Browser storage is full.'; }
  prompts = next;
  for (const l of listeners) l();
  return null;
}

/** Slash names are lowercase words joined by dashes. */
export const slashName = (name: string) => name.trim().replace(/^\/+/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32);

export function savePrompt(p: { id?: string; name: string; body: string }): string | null {
  const name = slashName(p.name);
  if (!name) return 'Give the prompt a name.';
  if (!p.body.trim()) return 'The prompt is empty.';
  if (prompts.some((x) => x.name === name && x.id !== p.id)) return `/${name} already exists.`;
  const id = p.id ?? `p-${Date.now().toString(36)}`;
  const entry = { id, name, body: p.body.trim() };
  return publish(p.id ? prompts.map((x) => (x.id === p.id ? entry : x)) : [...prompts, entry]);
}

export const deletePrompt = (id: string) => { publish(prompts.filter((x) => x.id !== id)); };

/** Prompts for the text typed after a leading slash: names that start with it first, then names or bodies that contain it. */
export function matchPrompts(list: SavedPrompt[], query: string): SavedPrompt[] {
  const q = query.toLowerCase();
  const starts = list.filter((p) => p.name.startsWith(q));
  const contains = list.filter((p) => !p.name.startsWith(q) && (p.name.includes(q) || p.body.toLowerCase().includes(q)));
  return [...starts, ...contains];
}

/** The slash query when the text is only "/word", else null. */
export const slashQuery = (text: string): string | null => /^\/([\w-]*)$/.exec(text)?.[1] ?? null;
