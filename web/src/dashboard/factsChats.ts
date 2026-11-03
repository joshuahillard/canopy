import { filterFacts, type Facts } from './facts';
import type { UsageRange } from './usageMath';

export type FactsChatRow = {
  id: string; engine: 'claude' | 'codex'; folder: string; project: string; title: string | null;
  tokens: number; cost: number; lastDay: string;
};

/** Most expensive chats from facts rows already windowed to the range. Chats from before Start fresh count too. */
export function factsChatRows(facts: Facts, range: UsageRange, now: number, limit = 8): FactsChatRow[] {
  const by = new Map<string, FactsChatRow>();
  for (const r of filterFacts(facts, null, range, now).rows) {
    if (r.session === '_') continue;
    const s = facts.sessions[r.session];
    const x = by.get(r.session) ?? {
      id: r.session, engine: (s?.engine ?? r.engine) === 'codex' ? 'codex' : 'claude', folder: s?.folder ?? r.folder,
      project: s?.project || r.project || '', title: s?.title ?? null, tokens: 0, cost: 0, lastDay: r.day,
    } as FactsChatRow;
    x.tokens += r.input + r.output + r.cacheWrite; x.cost += r.cost;
    if (r.day >= x.lastDay) x.lastDay = r.day;
    by.set(r.session, x);
  }
  return [...by.values()].sort((a, b) => b.cost - a.cost || b.tokens - a.tokens).slice(0, limit);
}
