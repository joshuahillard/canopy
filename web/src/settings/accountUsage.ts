import type { Limits } from '../statusbar/UsageMeter';

type Win = NonNullable<Limits['session']>;

const STATUS: Record<Limits['status'], string> = {
  ok: 'Ready', expired: 'Sign-in expired', 'signed-out': 'Signed out',
  'rate-limited': 'Usage check rate limited', unavailable: 'Usage unavailable', failed: 'Usage check failed',
};

export const limitsStatus = (l: Limits) => (l.auth && l.status !== 'signed-out' ? `Signed in with ${l.auth}` : STATUS[l.status]);

export const planLabel = (plan: string | null | undefined) => (plan ? plan[0].toUpperCase() + plan.slice(1) : null);

export function shownPercent(w: Win, showRemaining: boolean) {
  const used = Math.min(100, Math.max(0, Math.round(w.usedPercent)));
  return showRemaining ? 100 - used : used;
}

export const percentText = (w: Win, showRemaining: boolean) => `${shownPercent(w, showRemaining)}% ${showRemaining ? 'left' : 'used'}`;

export function meterWindows(l: Limits | null): { name: string; w: Win }[] {
  if (!l) return [];
  return [{ name: '5h', w: l.session }, { name: 'Weekly', w: l.weekly }].filter((m): m is { name: string; w: Win } => !!m.w);
}

/** Usage popover lists every provider window; missing session usage stays visible as not reported. */
export function usageMeterRows(l: Limits | null): { name: string; w: Win | null }[] {
  if (!l) return [];
  return [{ name: '5h', w: l.session }, { name: 'Weekly', w: l.weekly }];
}
