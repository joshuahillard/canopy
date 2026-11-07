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
  const d = DEFAULT_INBOX_FILTERS.status;
  if (!raw || typeof raw !== 'object') return { ...d };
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
  try {
    const text = localStorage.getItem(STORAGE(provider));
    if (!text) return { ...DEFAULT_INBOX_FILTERS, status: { ...DEFAULT_INBOX_FILTERS.status } };
    return parseFilters(JSON.parse(text));
  } catch {
    return { ...DEFAULT_INBOX_FILTERS, status: { ...DEFAULT_INBOX_FILTERS.status } };
  }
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
  return `#${item.number}`;
}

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
  const out = items.filter((item) => {
    if (item.provider === 'linear') {
      const pid = item.projectId?.trim() || LINEAR_NO_PROJECT;
      if (f.hiddenLinearProjects.includes(pid)) return false;
    } else {
      if (f.hiddenProjects.includes(item.repo)) return false;
      if (f.hiddenKinds.includes(item.kind)) return false;
    }
    if (window && now - Date.parse(item.updatedAt) > window) return false;
    if (!statusMatches(item, f.status)) return false;
    if (!searchMatch(item, f.search)) return false;
    return true;
  });
  out.sort((a, b) => {
    const dt = Date.parse(b.updatedAt) - Date.parse(a.updatedAt);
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
  if (f.assignedToMe || f.time !== 'all' || f.search.trim()) return true;
  if (provider === 'github') {
    if (f.hiddenProjects.length || f.hiddenKinds.length) return true;
    if (f.status.open || f.status.draft || f.status.closed || f.status.merged) return true;
  }
  if (provider === 'linear') {
    if (f.hiddenLinearProjects.length || (hiddenLinearTeams?.length ?? 0) > 0) return true;
    if (f.status.open || f.status.closed) return true;
  }
  if (!provider) {
    if (f.hiddenProjects.length || f.hiddenKinds.length || f.hiddenLinearProjects.length) return true;
    if (f.status.open || f.status.draft || f.status.closed || f.status.merged) return true;
  }
  return false;
}

export function linearProjectOptions(items: InboxItem[]): { id: string; name: string }[] {
  const byId = new Map<string, string>();
  let none = false;
  for (const item of items) {
    if (item.provider !== 'linear') continue;
    const id = item.projectId?.trim();
    if (id) byId.set(id, item.projectName?.trim() || id);
    else none = true;
  }
  const out = [...byId].map(([id, name]) => ({ id, name: name || id })).sort((a, b) => a.name.localeCompare(b.name));
  if (none) out.push({ id: LINEAR_NO_PROJECT, name: 'No project' });
  return out;
}

export function groupInboxItems(items: InboxItem[]): { label: string; items: InboxItem[] }[] {
  const groups: { label: string; items: InboxItem[] }[] = [];
  const index = new Map<string, number>();
  for (const item of items) {
    const label = item.provider === 'linear'
      ? (item.projectId?.trim() && item.projectName?.trim() ? `${item.teamName ?? item.repo} / ${item.projectName.trim()}` : (item.teamName ?? item.repo))
      : item.repo;
    let i = index.get(label);
    if (i == null) {
      i = groups.length;
      index.set(label, i);
      groups.push({ label, items: [] });
    }
    groups[i].items.push(item);
  }
  return groups;
}
