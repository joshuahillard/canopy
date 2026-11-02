/** Spend per chat over a sliding window, to catch one chat burning money fast. */
export const WINDOW_MS = 10 * 60_000;

export type Samples = Map<string, { at: number; cost: number }[]>;

/** Add this minute's costs, drop samples older than the window, and return chats whose spend in the window passed the limit. */
export function runaway(samples: Samples, costs: Record<string, number>, now: number, limit: number): { key: string; spent: number }[] {
  // Chats that stopped working leave the map once their samples age out, so it never grows without bound.
  for (const [key, list] of samples) {
    if (key in costs) continue;
    const kept = list.filter((s) => now - s.at <= WINDOW_MS);
    if (kept.length) samples.set(key, kept); else samples.delete(key);
  }
  const out: { key: string; spent: number }[] = [];
  for (const [key, cost] of Object.entries(costs)) {
    let list = (samples.get(key) ?? []).filter((s) => now - s.at <= WINDOW_MS);
    // A lower cost means the count restarted; measure from the new start, not the old high.
    if (list.length && cost < list[list.length - 1].cost) list = [];
    list.push({ at: now, cost });
    samples.set(key, list);
    const spent = cost - list[0].cost;
    if (spent >= limit) out.push({ key, spent });
  }
  return out;
}
