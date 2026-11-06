// Inbox filters, ported from MonoCode inboxFilters.ts and the matching parts of githubTasks.ts.
import type { InboxItem, InboxKind, InboxProvider } from './inboxModel';

export type InboxTime = 'all' | 'day' | 'week' | 'month';
export interface InboxFilters {
  assignedToMe: boolean;
  /** GitHub repos to hide. */
  hiddenProjects: string[];
  hiddenLinearProjects: string[];
  hiddenKinds: InboxKind[];
  time: InboxTime;
  status: { open: boolean; draft: boolean; closed: boolean; merged: boolean };
  search: string;
}

/** Stands in for "issue belongs to no Linear project" so that bucket can be hidden too. */
export const LINEAR_NO_PROJECT = '~none';
export const DEFAULT_INBOX_FILTERS: InboxFilters = {
  assignedToMe: false, hiddenProjects: [], hiddenLinearProjects: [], hiddenKinds: [], time: 'all',
  status: { open: false, draft: false, closed: false, merged: false }, search: '',
};

const DAY = 86_400_000;
const WINDOW = { day: DAY, week: 7 * DAY, month: 30 * DAY };
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string' && s.length > 0) : []);
const storeKey = (p: InboxProvider) => `canopy.inboxFilters.${p}`;

export function loadInboxFilters(provider: InboxProvider): InboxFilters {
  try {
    const p = JSON.parse(localStorage.getItem(storeKey(provider)) ?? 'null') as Partial<InboxFilters> | null;
    if (!p || typeof p !== 'object') return DEFAULT_INBOX_FILTERS;
    return {
      assignedToMe: p.assignedToMe === true,
      hiddenProjects: strings(p.hiddenProjects),
      hiddenLinearProjects: strings(p.hiddenLinearProjects),
      hiddenKinds: strings(p.hiddenKinds).filter((k): k is InboxKind => k === 'issue' || k === 'pr'),
      time: p.time === 'day' || p.time === 'week' || p.time === 'month' ? p.time : 'all',
      status: { open: p.status?.open === true, draft: p.status?.draft === true, closed: p.status?.closed === true, merged: p.status?.merged === true },
      search: typeof p.search === 'string' ? p.search : '',
    };
  } catch { return DEFAULT_INBOX_FILTERS; }
}
export function saveInboxFilters(provider: InboxProvider, f: InboxFilters) {
  try { localStorage.setItem(storeKey(provider), JSON.stringify(f)); } catch { /* quota */ }
}

export function inboxItemStatus(item: Pick<InboxItem, 'kind' | 'state' | 'draft' | 'stateType'>): 'Open' | 'Draft' | 'Closed' | 'Merged' {
  if (item.kind === 'linear') {
    const t = item.stateType?.trim().toLowerCase();
    return t === 'completed' || t === 'canceled' ? 'Closed' : 'Open';
  }
  if (item.state === 'merged') return 'Merged';
  if (item.state === 'closed') return 'Closed';
  return item.draft ? 'Draft' : 'Open';
}
export const inboxItemRef = (item: Pick<InboxItem, 'provider' | 'number' | 'identifier'>) =>
  item.provider === 'linear' ? item.identifier?.trim() || `#${item.number}` : `#${item.number}`;

function sortInboxItems(items: InboxItem[]): InboxItem[] {
  return [...items].sort((a, b) =>
    (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0) || a.repo.localeCompare(b.repo) || a.kind.localeCompare(b.kind) || b.number - a.number);
}

function matchesQuery(item: InboxItem, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const kind = item.kind === 'pr' ? 'pull request pr' : item.kind === 'linear' ? 'linear issue' : 'issue';
  return [item.title, item.repo, item.identifier, item.teamName, item.projectName, kind, `#${item.number}`, String(item.number),
    ...item.labels.map((l) => l.name), ...item.assignees.map((a) => a.login)].join(' ').toLowerCase().includes(needle);
}

/** `assignedToMe` is applied by the fetch (mine), so it is not re-checked here. */
export function applyInboxFilters(items: InboxItem[], f: InboxFilters, now = Date.now()): InboxItem[] {
  const repos = new Set(f.hiddenProjects), projects = new Set(f.hiddenLinearProjects), kinds = new Set(f.hiddenKinds);
  const { open, draft, closed, merged } = f.status;
  const anyStatus = open || draft || closed || merged;
  const start = f.time === 'all' ? 0 : now - WINDOW[f.time];
  return sortInboxItems(items.filter((i) => {
    if (i.provider === 'linear' ? projects.has(i.projectId?.trim() || LINEAR_NO_PROJECT) : repos.has(i.repo) || kinds.has(i.kind)) return false;
    if (start && !((Date.parse(i.updatedAt) || 0) >= start)) return false;
    if (anyStatus) {
      const s = inboxItemStatus(i);
      if (!((open && s === 'Open') || (draft && s === 'Draft') || (closed && s === 'Closed') || (merged && s === 'Merged'))) return false;
    }
    return matchesQuery(i, f.search);
  }));
}

/** No status box checked means no restriction, so the fetch widens with it. */
export function inboxFetchState(f: InboxFilters): 'open' | 'all' {
  const { open, draft, closed, merged } = f.status;
  return closed || merged ? 'all' : open || draft ? 'open' : 'all';
}

export function hasActiveInboxFilters(f: InboxFilters, provider?: InboxProvider, hiddenLinearTeams: string[] = []): boolean {
  const tracker = provider === 'linear';
  const { open, draft, closed, merged } = f.status;
  return f.assignedToMe || f.time !== 'all' || f.search.trim() !== '' || (tracker && hiddenLinearTeams.length > 0) ||
    (tracker ? f.hiddenLinearProjects.length > 0 : f.hiddenProjects.length > 0 || f.hiddenKinds.length > 0) ||
    open || closed || (!tracker && (draft || merged));
}

/** Every Linear project across items, name-sorted, plus a trailing "No project" when some issue has none. */
export function linearProjectOptions(items: InboxItem[]): { id: string; name: string }[] {
  const byId = new Map<string, string>();
  let none = false;
  for (const i of items) {
    if (i.provider !== 'linear') continue;
    const id = i.projectId?.trim() ?? '';
    if (!id) none = true; else if (!byId.has(id)) byId.set(id, i.projectName?.trim() || id);
  }
  const out = [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  if (none) out.push({ id: LINEAR_NO_PROJECT, name: 'No project' });
  return out;
}

/** GitHub groups by repo; Linear by team, then project. Groups keep first-seen order, so recent activity leads. */
export function groupInboxItems(items: InboxItem[]): { key: string; label: string; items: InboxItem[] }[] {
  const groups = new Map<string, { key: string; label: string; items: InboxItem[] }>();
  for (const i of items) {
    const linear = i.provider === 'linear';
    const team = i.teamName || i.repo;
    const project = i.projectName?.trim();
    const key = linear ? `${team}|${i.projectId?.trim() ?? ''}` : i.repo;
    const label = linear && project ? `${team} / ${project}` : linear ? team : i.repo;
    const g = groups.get(key) ?? { key, label, items: [] };
    g.items.push(i);
    groups.set(key, g);
  }
  return [...groups.values()];
}
