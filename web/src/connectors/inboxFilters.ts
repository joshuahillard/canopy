import type { InboxItem, InboxKind, InboxProvider } from './inboxModel';

export type InboxTime = 'all' | 'day' | 'week' | 'month';

export interface InboxFilters {
  assignedToMe: boolean;
  hiddenProjects: string[];
  hiddenLinearProjects: string[];
  hiddenKinds: InboxKind[];
  time: InboxTime;
  status: { open: boolean; draft: boolean; closed: boolean; merged: boolean };
  search: string;
}

export const LINEAR_NO_PROJECT = '~none';

export const DEFAULT_INBOX_FILTERS: InboxFilters = {
  assignedToMe: false,
  hiddenProjects: [],
  hiddenLinearProjects: [],
  hiddenKinds: [],
  time: 'all',
  status: { open: false, draft: false, closed: false, merged: false },
  search: '',
};

const STORAGE = (p: InboxProvider) => `canopy.inboxFilters.${p}`;
const TIMES = new Set<InboxTime>(['all', 'day', 'week', 'month']);
const KINDS = new Set<InboxKind>(['issue', 'pr']);

function normStatus(raw: unknown): InboxFilters['status'] {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_INBOX_FILTERS.status };
  const s = raw as Record<string, unknown>;
  return {
    open: s.open === true,
    draft: s.draft === true,
    closed: s.closed === true,
    merged: s.merged === true,
  };
}

function normStrings(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is string => typeof x === 'string' && x.length > 0);
}

function parseFilters(raw: unknown): InboxFilters {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_INBOX_FILTERS, status: { ...DEFAULT_INBOX_FILTERS.status } };
  const o = raw as Record<string, unknown>;
  const time = typeof o.time === 'string' && TIMES.has(o.time as InboxTime) ? (o.time as InboxTime) : 'all';
  const hiddenKinds = normStrings(o.hiddenKinds).filter((k) => KINDS.has(k as InboxKind)) as InboxKind[];
  return {
    assignedToMe: o.assignedToMe === true,
    hiddenProjects: normStrings(o.hiddenProjects),
    hiddenLinearProjects: normStrings(o.hiddenLinearProjects),
    hiddenKinds,
    time,
    status: normStatus(o.status),
    search: typeof o.search === 'string' ? o.search : '',
  };
}

export function loadInboxFilters(provider: InboxProvider): InboxFilters {
  try { return parseFilters(JSON.parse(localStorage.getItem(STORAGE(provider)) ?? 'null')); } catch { return parseFilters(null); }
}

export function saveInboxFilters(provider: InboxProvider, f: InboxFilters): void {
  try { localStorage.setItem(STORAGE(provider), JSON.stringify(f)); } catch { /* offline or private mode */ }
}

const linearDone = (t?: string) => {
  if (!t) return false;
  const n = t.toLowerCase().replace(/\s+/g, '');
  return n === 'completed' || n === 'canceled';
};

export function inboxItemStatus(item: InboxItem): 'Open' | 'Draft' | 'Closed' | 'Merged' {
  if (item.provider === 'linear') return linearDone(item.stateType) ? 'Closed' : 'Open';
  if (item.state === 'merged') return 'Merged';
  if (item.state === 'closed') return 'Closed';
  if (item.draft) return 'Draft';
  return 'Open';
}

export function inboxItemRef(item: InboxItem): string {
  if (item.provider === 'linear') {
    const id = item.identifier?.trim();
    return id || `#${item.number}`;
  }
  return item.provider === 'github' || item.number ? `#${item.number}` : '';
}

const at = (item: InboxItem) => Date.parse(item.updatedAt) || 0;
const MS = { day: 86_400_000, week: 7 * 86_400_000, month: 30 * 86_400_000 };

function statusMatches(item: InboxItem, status: InboxFilters['status']): boolean {
  const any = status.open || status.draft || status.closed || status.merged;
  if (!any) return true;
  const s = inboxItemStatus(item);
  return (status.open && s === 'Open') || (status.draft && s === 'Draft') || (status.closed && s === 'Closed') || (status.merged && s === 'Merged');
}

const kindHay = (item: InboxItem) => {
  if (item.kind === 'pr') return 'pull request pr';
  if (item.provider === 'linear') return 'linear issue';
  return 'issue';
};

function searchMatch(item: InboxItem, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const parts = [
    item.title,
    item.repo,
    item.identifier ?? '',
    item.teamName ?? '',
    item.projectName ?? '',
    kindHay(item),
    `#${item.number}`,
    String(item.number),
    ...item.labels.map((l) => l.name),
    ...item.assignees.map((a) => a.login),
  ];
  const hay = parts.join(' ').toLowerCase();
  return hay.includes(needle);
}

export function applyInboxFilters(items: InboxItem[], f: InboxFilters, now = Date.now()): InboxItem[] {
  const window = f.time === 'all' ? 0 : MS[f.time];
  const repos = new Set(f.hiddenProjects), projects = new Set(f.hiddenLinearProjects), kinds = new Set<InboxKind>(f.hiddenKinds);
  const out = items.filter((item) => {
    if (item.provider === 'linear') {
      if (projects.has(item.projectId?.trim() || LINEAR_NO_PROJECT)) return false;
    } else if (repos.has(item.repo) || kinds.has(item.kind)) return false;
    if (window && now - at(item) > window) return false;
    if (!statusMatches(item, f.status)) return false;
    if (!searchMatch(item, f.search)) return false;
    return true;
  });
  out.sort((a, b) => {
    const dt = at(b) - at(a);
    if (dt) return dt;
    const dr = a.repo.localeCompare(b.repo);
    if (dr) return dr;
    const dk = a.kind.localeCompare(b.kind);
    if (dk) return dk;
    return b.number - a.number;
  });
  return out;
}

export function inboxFetchState(f: InboxFilters): 'open' | 'all' {
  const { open, draft, closed, merged } = f.status;
  if (closed || merged) return 'all';
  if (open || draft) return 'open';
  return 'all';
}

export function hasActiveInboxFilters(f: InboxFilters, provider?: InboxProvider, hiddenLinearTeams?: string[]): boolean {
  if (f.assignedToMe || f.time !== 'all' || f.search.trim() || f.status.open || f.status.closed) return true;
  // Linear has no drafts or merges; GitHub has no Linear projects or teams.
  if (provider === 'linear') return f.hiddenLinearProjects.length > 0 || (hiddenLinearTeams?.length ?? 0) > 0;
  return f.hiddenProjects.length > 0 || f.hiddenKinds.length > 0 || f.status.draft || f.status.merged;
}

export function linearProjectOptions(items: InboxItem[]): { id: string; name: string }[] {
  const byId = new Map<string, string>();
  let none = false;
  for (const item of items) {
    if (item.provider !== 'linear') continue;
    const id = item.projectId?.trim();
    if (!id) none = true;
    else if (!byId.has(id) || byId.get(id) === id) byId.set(id, item.projectName?.trim() || id);
  }
  const out = [...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  if (none) out.push({ id: LINEAR_NO_PROJECT, name: 'No project' });
  return out;
}

export function groupInboxItems(items: InboxItem[]): { key: string; label: string; items: InboxItem[] }[] {
  const groups = new Map<string, { key: string; label: string; items: InboxItem[] }>();
  for (const item of items) {
    let key = item.repo, label = item.repo;
    if (item.provider === 'linear') {
      const team = item.teamName || item.repo, project = item.projectName?.trim();
      key = `${team}|${item.projectId?.trim() ?? ''}`;
      label = project ? `${team} / ${project}` : team;
    }
    const group = groups.get(key) ?? { key, label, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()];
}
