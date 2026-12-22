import type { Tokens } from '../../shared/types';

// USD per million tokens, standard global API pricing, verified 2026-11-01:
// https://platform.claude.com/docs/en/about-claude/pricing
// Legacy writes without TTL use the 5-minute rate. Per-request prompt lengths
// are unavailable, so Haiku uses the <=100k prompt rate.
export const PRICES: Record<string, Tokens> = {
  // Fable 5.1 list price from the claude-api skill model table (cached 2026-10-06); cache writes use the same 1.25x and 2x input multipliers.
  'claude-fable-5-1': { input: 10, output: 50, cacheRead: 0.25, cacheWrite: 12.5, cacheWrite1h: 20 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5, cacheWrite1h: 8 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5, cacheWrite1h: 4 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125, cacheWrite1h: 0.2 },
};
// unverified: unknown models use Sonnet 5.5 as a fallback estimate, not a quoted price.
export const FALLBACK_PRICE: Tokens = PRICES['claude-sonnet-5-5'];

/** True when the model has a quoted price; others report a cost of 0 from the server. */
// unverified: a newer Claude version with no quoted price uses its family's listed price as an estimate.
const priceKey = (model: string | null | undefined) => {
  const id = model?.replace(/\[[^\]]*\]$/, '');
  const keys = Object.keys(PRICES);
  return keys.find(key => id === key || id?.startsWith(key + '-')) ?? keys.find(key => key.split('-')[1] === /^claude-(\w+)-/.exec(id ?? '')?.[1]);
};
export const isPriced = (model: string) => !!priceKey(model);

export function costOf(model: string | null | undefined, tokens?: Partial<Tokens> | null, tokensByModel?: Record<string, Tokens>): number {
  if (tokensByModel && Object.keys(tokensByModel).length) {
    return Object.entries(tokensByModel).reduce((sum, [name, usage]) => sum + costOf(name, usage), 0);
  }
  const key = priceKey(model);
  const price = key ? PRICES[key] : FALLBACK_PRICE;
  return (Object.keys(price) as (keyof Tokens)[]).reduce((sum, key) => sum + (tokens?.[key] || 0) * price[key], 0) / 1_000_000;
}
