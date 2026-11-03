/** The chat list's order: least recent activity at the top, most recent at the bottom, ties by key (Josh 2026-11-03). */
export const byLast = <T extends { key: string; last: number }>(rows: T[]): T[] =>
  [...rows].sort((a, b) => a.last - b.last || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
