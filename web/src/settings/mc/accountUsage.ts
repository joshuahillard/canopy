// Account status and usage meters on Settings > Providers, from the Claude limits the server already serves (GET /api/limits).
import type { Limits } from '../../statusbar/UsageMeter';

type Win = NonNullable<Limits['weekly']>;

export const LIMITS_STATUS: Record<Limits['status'], string> = {
  ok: 'Ready', expired: 'Claude sign-in expired', 'signed-out': 'Signed out', 'rate-limited': 'Usage check rate limited', unavailable: 'Usage unavailable', failed: 'Usage check failed',
};

export const planLabel = (plan: string | null | undefined) => (plan ? plan[0].toUpperCase() + plan.slice(1) : null);

/** The percent a meter shows: what is left, or what is used when Show remaining usage is off. */
export function shownPercent(w: Win, showRemaining: boolean) {
  const used = Math.min(100, Math.max(0, Math.round(w.usedPercent)));
  return showRemaining ? 100 - used : used;
}

export const percentText = (w: Win, showRemaining: boolean) => `${shownPercent(w, showRemaining)}% ${showRemaining ? 'left' : 'used'}`;

/** The 5 hour and weekly windows that have data, in that order. */
export const meterWindows = (l: Limits | null): { name: string; w: Win }[] =>
  [{ name: '5h', w: l?.session }, { name: 'Weekly', w: l?.weekly }].filter((m): m is { name: string; w: Win } => !!m.w);
