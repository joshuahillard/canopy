import { useEffect, useState } from 'react';

export interface Skill { name: string; description: string; group: 'Foreman' | 'Skills' | 'Commands' }

let cache: Promise<Skill[]> | null = null;
/** Skills and commands the server found on disk, fetched once; a failed fetch is retried on the next call. */
export function loadSkills(): Promise<Skill[]> {
  cache ??= fetch('/api/projects/foreman-skills')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((b: { skills?: Skill[] }) => b.skills ?? [])
    .catch(() => { cache = null; return []; });
  return cache;
}

export function useSkills(active = true): Skill[] {
  const [skills, setSkills] = useState<Skill[]>([]);
  useEffect(() => { if (active) void loadSkills().then(setSkills); }, [active]);
  return skills;
}

/** Name prefix first, then names and descriptions that contain the query; query is the text after "/". */
export function matchSkills(list: Skill[], query: string): Skill[] {
  const q = query.toLowerCase();
  const starts = list.filter((s) => s.name.toLowerCase().startsWith(q));
  const rest = list.filter((s) => !s.name.toLowerCase().startsWith(q) && (s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q)));
  return [...starts, ...rest];
}
