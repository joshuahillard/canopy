import { useSyncExternalStore } from 'react';
import { liveIdFromKey } from '../api';
import type { Automation } from '../automations/model';
import type { Row } from '../sidebarRows';

/** What the sidebar says one project owns. The project page reads this instead of re-deriving ownership, so the two never disagree. */
export interface ProjectPageData { folder: string; name: string; rows: Row[]; automations: Automation[]; nested: string[] }

let data: ProjectPageData | null = null;
let sig = '';
const subs = new Set<() => void>();

export function publishProjectPage(next: ProjectPageData | null) {
  const s = next ? JSON.stringify([next.folder, next.name, next.rows.map((r) => [r.key, r.title, r.status, r.last, r.live?.id]), next.automations, next.nested]) : '';
  if (s === sig) return;
  sig = s; data = next;
  subs.forEach((f) => f());
}

/** The published data when it belongs to this folder; another project's data is never returned. */
export const useProjectPageData = (folder: string): ProjectPageData | null => {
  const d = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => data, () => null);
  return d?.folder === folder ? d : null;
};

/** Chats Josh typed into, newest first: a chat an automation run started is not one. */
export const ownChats = (rows: Row[], runIds: ReadonlySet<string>) =>
  rows.filter((r) => !runIds.has(r.live?.id ?? '') && !runIds.has(liveIdFromKey(r.key) ?? '')).sort((a, b) => b.last - a.last);
