import type { Tokens } from '../../shared/types';

// USD per million tokens, standard global API pricing, verified 2026-11-01:
// https://platform.claude.com/docs/en/about-claude/pricing
// Cache writes use the 5-minute rate. Aggregate usage lacks TTL and per-request
// prompt lengths, so costOf is an estimate, including Haiku's <=100k prompt rate.
export const PRICES: Record<string, Tokens> = {
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};
export const HAIKU_LONG_PROMPT: Tokens = { input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 };
// unverified: unknown models use Sonnet 5.5 as a fallback estimate, not a quoted price.
export const FALLBACK_PRICE: Tokens = PRICES['claude-sonnet-5-5'];

export function costOf(model: string | null | undefined, tokens?: Partial<Tokens> | null): number {
  const key = Object.keys(PRICES).find(key => model === key || model?.startsWith(key + '-'));
  const price = key ? PRICES[key] : FALLBACK_PRICE;
  return (Object.keys(price) as (keyof Tokens)[]).reduce((sum, key) => sum + (tokens?.[key] || 0) * price[key], 0) / 1_000_000;
}
