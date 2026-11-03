export const AGE_OPTIONS = [
  { id: 'today', label: 'Today', days: 0 },
  { id: '3d', label: '3 days', days: 3 },
  { id: '7d', label: '7 days', days: 7 },
  { id: '30d', label: '30 days', days: 30 },
  { id: 'all', label: 'All', days: Infinity },
] as const;
export type AgeId = (typeof AGE_OPTIONS)[number]['id'];
export const DEFAULT_AGE: AgeId = '7d';
export const asAge = (v: string | null | undefined): AgeId => AGE_OPTIONS.find((o) => o.id === v)?.id ?? DEFAULT_AGE;

/** Oldest `last` (ms) a chat may have and still show. Today means since local midnight; N days means the last N x 24 hours. */
export function ageCutoff(age: AgeId, now: number): number {
  if (age === 'all') return -Infinity;
  if (age === 'today') return new Date(now).setHours(0, 0, 0, 0);
  return now - AGE_OPTIONS.find((o) => o.id === age)!.days * 86400000;
}

/** Splits rows into those inside the age window and a count of older ones. `keep` rows (pinned, open) always stay. */
export function filterByAge<T extends { last: number }>(rows: T[], age: AgeId, now: number, keep: (r: T) => boolean): { shown: T[]; hidden: number } {
  const cut = ageCutoff(age, now);
  const shown = rows.filter((r) => r.last >= cut || keep(r));
  return { shown, hidden: rows.length - shown.length };
}

/** Rows whose searchable text contains every typed query exactly as typed (case-insensitive). An empty query keeps all rows; pinned or working rows get no exemption. */
export function filterByQuery<T>(rows: T[], query: string, text: (r: T) => string): T[] {
  const q = query.trim().toLowerCase();
  return q ? rows.filter((r) => text(r).toLowerCase().includes(q)) : rows;
}
