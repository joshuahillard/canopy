export interface WorkItem { source: 'github' | 'linear'; id: string; kind: 'pr' | 'issue'; repo: string; ref: string; title: string; url: string; state: 'open' | 'closed' | 'merged'; author: string; assignees: string[]; at: string }
export interface WorkFilter { repo: string; state: 'all' | 'open' | 'closed' | 'merged'; kind: 'all' | 'pr' | 'issue'; person: string; text: string }
export const NO_FILTER: WorkFilter = { repo: '', state: 'all', kind: 'all', person: '', text: '' };

export function filterWork(items: WorkItem[], f: WorkFilter): WorkItem[] {
  const text = f.text.trim().toLowerCase();
  const person = f.person.trim().toLowerCase();
  return items.filter((i) =>
    (!f.repo || i.repo === f.repo) &&
    (f.state === 'all' || i.state === f.state) &&
    (f.kind === 'all' || i.kind === f.kind) &&
    (!person || [i.author, ...i.assignees].some((p) => p.toLowerCase().includes(person))) &&
    (!text || [i.title, i.ref, i.repo].some((s) => s.toLowerCase().includes(text))));
}

export const repoOptions = (items: { repo: string }[]): string[] => [...new Set(items.map((i) => i.repo).filter(Boolean))].sort();
