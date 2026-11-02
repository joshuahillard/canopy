/** Spend per chat over a sliding window, to catch one chat burning money fast. */
export const WINDOW_MS = 10 * 60_000;

export type Samples = Map<string, { at: number; cost: number }[]>;

/** Add this minute's costs, drop samples older than the window, and return chats whose spend in the window passed the limit. */
export function runaway(samples: Samples, costs: Record<string, number>, now: number, limit: number): { key: string; spent: number }[] {
  const out: { key: string; spent: number }[] = [];
  for (const [key, cost] of Object.entries(costs)) {
    const list = (samples.get(key) ?? []).filter((s) => now - s.at <= WINDOW_MS);
    list.push({ at: now, cost });
    samples.set(key, list);
    const spent = cost - list[0].cost;
    if (spent >= limit) out.push({ key, spent });
  }
  return out;
}
