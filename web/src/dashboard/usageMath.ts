import type { UsageDay } from './usageTypes';

/** 'all' is used by widgets pointed at a data set: the set has already cut the days. */
export type UsageRange = 'today' | 'days7' | 'days30' | 'days90' | 'year' | 'all';
export const RANGE_LABEL: Record<UsageRange, string> = {
  today: 'Today', days7: '7 days', days30: '30 days', days90: '90 days', year: '1 year', all: 'All time',
};
const RANGE_DAYS: Record<UsageRange, number> = { today: 1, days7: 7, days30: 30, days90: 90, year: 365, all: 36500 };

export const dayKey = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** First local day key inside the range that ends today. */
export function rangeStart(range: UsageRange, now: number): string {
  const d = new Date(now);
  return dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - (RANGE_DAYS[range] - 1)).getTime());
}

export function inRange(days: UsageDay[], range: UsageRange, now: number): UsageDay[] {
  const from = rangeStart(range, now), to = dayKey(now);
  return days.filter(d => d.day >= from && d.day <= to);
}

const matches = (model: string, filter: string | null) => !filter || model === filter;

/** Per-day value for the block graph, optionally for one model. */
export function dayValues(days: UsageDay[], metric: 'tokens' | 'cost', model: string | null = null): Record<string, number> {
  const out: Record<string, number> = {};
  for (const d of days) {
    let v = 0;
    for (const [m, x] of Object.entries(d.byModel)) if (matches(m, model)) v += x[metric];
    if (v > 0) out[d.day] = v;
  }
  return out;
}

export function totals(days: UsageDay[]) {
  let tokens = 0, cost = 0, msgs = 0, activeMinutes = 0;
  for (const d of days) {
    activeMinutes += d.activeMinutes;
    for (const x of Object.values(d.byModel)) { tokens += x.tokens; cost += x.cost; msgs += x.msgs; }
  }
  return { tokens, cost, msgs, activeMinutes };
}

export function modelRows(days: UsageDay[]) {
  const by = new Map<string, { model: string; tokens: number; cost: number; msgs: number }>();
  for (const d of days) for (const [model, x] of Object.entries(d.byModel)) {
    const r = by.get(model) ?? { model, tokens: 0, cost: 0, msgs: 0 };
    r.tokens += x.tokens; r.cost += x.cost; r.msgs += x.msgs;
    by.set(model, r);
  }
  const rows = [...by.values()].sort((a, b) => b.tokens - a.tokens);
  const all = rows.reduce((s, r) => s + r.tokens, 0) || 1;
  return rows.map(r => ({ ...r, share: r.tokens / all }));
}

/** "C:\\Users\\Josh\\Documents\\Vault" and "/home/josh/Documents/Vault" both become "~/Documents/Vault". */
export function homeRelative(path: string): string {
  const p = path.replace(/\\/g, '/').replace(/^\/\/\?\//, '').replace(/(.)\/+$/, '$1');
  if (!p) return 'unknown';
  const m = /^(?:[a-z]:)?\/(?:users|home)\/[^/]+(\/.*)?$/i.exec(p);
  return m ? `~${m[1] ?? ''}` : p;
}

export function folderRows(days: UsageDay[], limit = 8) {
  const by = new Map<string, { path: string; tokens: number; cost: number }>();
  for (const d of days) for (const [path, x] of Object.entries(d.byFolder)) {
    const key = homeRelative(path).toLowerCase();
    const r = by.get(key) ?? { path: homeRelative(path), tokens: 0, cost: 0 };
    r.tokens += x.tokens; r.cost += x.cost;
    by.set(key, r);
  }
  const rows = [...by.values()].sort((a, b) => b.tokens - a.tokens);
  const all = rows.reduce((s, r) => s + r.tokens, 0) || 1;
  return rows.slice(0, limit).map(r => ({ ...r, share: r.tokens / all }));
}

export function agentRows(days: UsageDay[]) {
  const by = new Map<string, { type: string; ok: number; failed: number }>();
  for (const d of days) for (const [type, x] of Object.entries(d.agents)) {
    const r = by.get(type) ?? { type, ok: 0, failed: 0 };
    r.ok += x.ok; r.failed += x.failed;
    by.set(type, r);
  }
  return [...by.values()].sort((a, b) => b.ok + b.failed - (a.ok + a.failed));
}

/** Days in the range. All time runs from the first day with usage (at least 30) to today. */
export function spanDays(days: UsageDay[], range: UsageRange, now: number): number {
  if (range !== 'all') return RANGE_DAYS[range];
  const first = days.reduce<string | null>((m, d) => (m === null || d.day < m ? d.day : m), null);
  if (!first) return 30;
  const [y, mo, da] = first.split('-').map(Number);
  const t = new Date(now);
  const gap = Math.round((Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) - Date.UTC(y, mo - 1, da)) / 86_400_000);
  return Math.max(30, gap + 1);
}

export type Grain = 'day' | 'week' | 'month';
/** Bars stay readable: daily up to 120 days, weekly up to 2 years, then monthly. */
export const grainFor = (n: number): Grain => (n <= 120 ? 'day' : n <= 730 ? 'week' : 'month');

/** First day of the week (Monday) or month that holds the day. */
export function bucketStart(day: string, grain: Grain): string {
  if (grain === 'day') return day;
  const [y, m, d] = day.split('-').map(Number);
  return grain === 'month'
    ? `${y}-${String(m).padStart(2, '0')}-01`
    : dayKey(new Date(y, m - 1, d - ((new Date(y, m - 1, d).getDay() + 6) % 7)).getTime());
}

type Point = { day: string; value: number; byModel: Record<string, number> };
/** Sums a daily series into weeks (starting Monday) or months. Each bucket is keyed by its first day. */
export function bucketSeries(series: Point[], grain: Grain): Point[] {
  if (grain === 'day') return series;
  const out = new Map<string, Point>();
  for (const p of series) {
    const key = bucketStart(p.day, grain);
    const b = out.get(key) ?? { day: key, value: 0, byModel: {} };
    b.value += p.value;
    for (const [model, v] of Object.entries(p.byModel)) b.byModel[model] = (b.byModel[model] ?? 0) + v;
    out.set(key, b);
  }
  return [...out.values()];
}

/** Day keys from `from` to `to`, both local YYYY-MM-DD and included. */
function daysBetween(from: string, to: string): string[] {
  const [y, m, d] = from.split('-').map(Number);
  const out: string[] = [];
  for (let i = 0; out.length < 36600; i++) {
    const day = dayKey(new Date(y, m - 1, d + i).getTime());
    if (day > to) break;
    out.push(day);
  }
  return out;
}

/** One entry per calendar day in the range, zero-filled, for bar charts. A window (a data set's own from and to) sets the days instead. */
export function dailySeries(days: UsageDay[], range: UsageRange, now: number, metric: 'tokens' | 'cost', win?: { from: string; to: string }) {
  const byDay = new Map(days.map(d => [d.day, d]));
  const d0 = new Date(now);
  const n = win ? 0 : spanDays(days, range, now);
  const keys = win ? daysBetween(win.from, win.to) : Array.from({ length: n }, (_, i) => dayKey(new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() - (n - 1 - i)).getTime()));
  const out: { day: string; value: number; byModel: Record<string, number> }[] = [];
  for (const day of keys) {
    const src = byDay.get(day);
    const byModel: Record<string, number> = {};
    let value = 0;
    for (const [m, x] of Object.entries(src?.byModel ?? {})) { byModel[m] = x[metric]; value += x[metric]; }
    out.push({ day, value, byModel });
  }
  return out;
}

/** Longest run of consecutive days with any usage, and the run ending today or yesterday. */
export function streaks(values: Record<string, number>, now: number) {
  const keys = Object.keys(values).filter(k => values[k] > 0).sort();
  let longest = 0, run = 0, prev = '';
  const next = (k: string) => { const [y, m, d] = k.split('-').map(Number); return dayKey(new Date(y, m - 1, d + 1).getTime()); };
  for (const k of keys) {
    run = prev && next(prev) === k ? run + 1 : 1;
    longest = Math.max(longest, run);
    prev = k;
  }
  const today = dayKey(now);
  const d = new Date(now);
  const yesterday = dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1).getTime());
  const current = prev === today || prev === yesterday ? run : 0;
  return { longest, current };
}

/** Active minutes by weekday (0 = Sunday) and local hour, from per-day hour arrays. */
export function hourCells(days: UsageDay[]): number[][] {
  const cells = Array.from({ length: 7 }, () => new Array<number>(24).fill(0));
  for (const d of days) {
    if (!d.hours) continue;
    const [y, m, dd] = d.day.split('-').map(Number);
    const row = cells[new Date(y, m - 1, dd).getDay()];
    d.hours.forEach((v, h) => { row[h] += v; });
  }
  return cells;
}

export function sessionRows(days: UsageDay[], limit = 8) {
  const by = new Map<string, { id: string; engine: 'claude' | 'codex'; folder: string; tokens: number; cost: number; lastDay: string }>();
  for (const d of days) for (const [id, x] of Object.entries(d.bySession ?? {})) {
    if (x.old) continue;
    const r = by.get(id) ?? { id, engine: x.engine, folder: x.folder, tokens: 0, cost: 0, lastDay: d.day };
    r.tokens += x.tokens; r.cost += x.cost;
    if (d.day >= r.lastDay) r.lastDay = d.day;
    by.set(id, r);
  }
  return [...by.values()].sort((a, b) => b.cost - a.cost || b.tokens - a.tokens).slice(0, limit);
}

/** Calendar month to date: spent, a straight-line projection, and daily cost so far. */
export function monthToDate(days: UsageDay[], now: number) {
  const d = new Date(now);
  const prefix = dayKey(now).slice(0, 8);
  const daysInMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const daysElapsed = d.getDate();
  const byDay = new Map(days.filter(x => x.day.startsWith(prefix)).map(x => [x.day, x]));
  const series: number[] = [];
  for (let i = 1; i <= daysElapsed; i++) {
    const x = byDay.get(`${prefix}${String(i).padStart(2, '0')}`);
    series.push(x ? Object.values(x.byModel).reduce((s, m) => s + m.cost, 0) : 0);
  }
  const spent = series.reduce((a, b) => a + b, 0);
  // Remaining days at the average of the 30 finished days before today, so one busy day early in the month does not set the pace.
  const today = dayKey(now);
  const from = dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 30).getTime());
  const cost = (x: UsageDay) => Object.values(x.byModel).reduce((s, m) => s + m.cost, 0);
  const dailyAverage = days.filter(x => x.day >= from && x.day < today).reduce((s, x) => s + cost(x), 0) / 30;
  const projected = spent + dailyAverage * (daysInMonth - daysElapsed);
  const lastPrefix = dayKey(new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime()).slice(0, 8);
  const lastMonth = days.filter(x => x.day.startsWith(lastPrefix)).reduce((s, x) => s + cost(x), 0);
  return { spent, projected, dailyAverage, lastMonth, daysElapsed, daysInMonth, series };
}

export function toolRows(days: UsageDay[], limit = 10) {
  const by = new Map<string, { name: string; calls: number; errors: number }>();
  for (const d of days) for (const [name, x] of Object.entries(d.tools ?? {})) {
    const r = by.get(name) ?? { name, calls: 0, errors: 0 };
    r.calls += x.calls; r.errors += x.errors;
    by.set(name, r);
  }
  return [...by.values()].sort((a, b) => b.calls - a.calls).slice(0, limit);
}

export function cacheTotals(days: UsageDay[]) {
  let reads = 0, saved = 0, cost = 0;
  const series: number[] = [];
  for (const d of days) {
    let daySaved = 0;
    for (const x of Object.values(d.cache ?? {})) { reads += x.reads; daySaved += x.saved; }
    for (const x of Object.values(d.byModel)) cost += x.cost;
    saved += daySaved;
    series.push(daySaved);
  }
  return { reads, saved, cost, series };
}

/** Daily usage as CSV: one row per day and model. */
export function usageCsv(days: UsageDay[]): string {
  const rows = ['day,model,tokens,cost_usd,messages'];
  // Quote every text field and neutralize a leading = + - @ so a spreadsheet never runs it as a formula.
  const text = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
  for (const d of days) for (const [m, x] of Object.entries(d.byModel)) rows.push(`${d.day},${text(m)},${x.tokens},${x.cost.toFixed(4)},${x.msgs}`);
  return rows.join('\n') + '\n';
}

/** Days in [today - from, today - to], counted back from today (0 = today). */
function daysBack(days: UsageDay[], now: number, from: number, to: number): UsageDay[] {
  const d = new Date(now);
  const key = (n: number) => dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - n).getTime());
  return days.filter(x => x.day >= key(from) && x.day <= key(to));
}

/**
 * Compares the last n full days with the n days before them, so a day still in progress never reads as a drop.
 * "Last 7 full days up 12% on the 7 before", or null for today, the year (history keeps one year only) or no baseline.
 */
export function periodChange(days: UsageDay[], range: UsageRange, now: number, metric: 'cost' | 'tokens' | 'activeMinutes'): string | null {
  if (range === 'today' || range === 'year' || range === 'all') return null;
  const n = RANGE_DAYS[range];
  // No comparison until history covers the whole earlier window.
  const d = new Date(now);
  const earliest = dayKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 2 * n).getTime());
  if (!days.length || days[0].day > earliest) return null;
  const current = totals(daysBack(days, now, n, 1))[metric];
  const previous = totals(daysBack(days, now, 2 * n, n + 1))[metric];
  if (!(previous > 0)) return null;
  const pct = Math.round(((current - previous) / previous) * 100);
  const how = pct === 0 ? 'same as' : pct >= 200 ? `${Math.round(current / previous)} times` : `${pct > 0 ? 'up' : 'down'} ${Math.abs(pct)}% on`;
  return `Last ${n} full days ${how} the ${n} before`;
}

/** "4% errors", "0.5% errors" or "no errors". Capped at 100% because an error can land on the day after its call. */
/** Minutes as "45 min" or "2 h 05 min", rounded to the minute first so 119.8 reads 2 h 00 min, never 1 h 60 min. */
export function fmtMinutes(m: number): string {
  const n = Math.round(m);
  return n < 60 ? `${n} min` : `${Math.floor(n / 60)} h ${String(n % 60).padStart(2, '0')} min`;
}

/** Token count as 950, 12.3K, 4.5M or 1.20B; a value that rounds to 1000 of a unit moves up a unit (1.0M, never 1000K). */
export function fmtTokenCount(v: number): string {
  const a = Math.abs(v);
  const pick = (d: number, digits: number, unit: string) => { const s = (v / d).toFixed(digits); return Math.abs(Number(s)) < 1000 ? `${s}${unit}` : null; };
  if (Math.abs(Math.round(v)) < 1000) return String(Math.round(v));
  return (a < 1e6 && pick(1e3, a >= 1e5 ? 0 : 1, 'K')) || (a < 1e9 && pick(1e6, 1, 'M')) || `${(v / 1e9).toFixed(2)}B`;
}

export function errorRateWords(calls: number, errors: number): string {
  if (!(errors > 0)) return 'no errors';
  // Failures land on the day of the result, so a period can hold errors whose calls were the day before.
  if (!(calls > 0)) return `${errors} ${errors === 1 ? 'error' : 'errors'}`;
  const pct = Math.min(100, (errors / calls) * 100);
  return `${pct < 10 ? Number(pct.toFixed(1)) : Math.round(pct)}% errors`;
}

export type TimelineChat = { key: string; since: number; last: number };
/** Bars for a time-axis timeline over the last `spanMs`: left and width as 0..1 of the axis. Chats outside the window are dropped; every bar is at least `minWidth` wide. */
export function timelineBars<T extends TimelineChat>(chats: T[], now: number, spanMs: number, minWidth = 0.006): (T & { left: number; width: number })[] {
  const start = now - spanMs;
  const out: (T & { left: number; width: number })[] = [];
  for (const c of chats) {
    const end = Math.min(Math.max(c.last, c.since), now);
    if (end < start || c.since > now) continue;
    const a = (Math.max(c.since, start) - start) / spanMs, b = (end - start) / spanMs;
    const width = Math.max(minWidth, b - a);
    out.push({ ...c, left: Math.min(a, 1 - width), width });
  }
  return out.sort((x, y) => y.last - x.last);
}

type CostRow = { folder: string; project: string; engine: string; model: string; cost: number };
/** Cost grouped by content project or by folder (folders merge home-relative, case-insensitive). `subscription` is true when every row in the group is on a plan, so cost 0 means "subscription". */
export function costGroups(rows: CostRow[], by: 'project' | 'folder', plan: (model: string, engine: string) => boolean): { key: string; label: string; cost: number; subscription: boolean }[] {
  const map = new Map<string, { key: string; label: string; cost: number; paid: boolean; any: boolean }>();
  for (const r of rows) {
    const label = by === 'project' ? r.project || 'Unknown' : homeRelative(r.folder);
    const key = label.toLowerCase();
    const g = map.get(key) ?? { key, label, cost: 0, paid: false, any: false };
    g.cost += r.cost; g.any = true;
    if (!plan(r.model, r.engine)) g.paid = true;
    map.set(key, g);
  }
  return [...map.values()].map(g => ({ key: g.key, label: g.label, cost: g.cost, subscription: g.any && !g.paid })).sort((a, b) => b.cost - a.cost);
}

/** Value per local hour 0..23 on one day. */
export function hourTotals(rows: { day: string; hour: number; msgs: number; input: number; output: number; cacheWrite: number; cacheRead: number }[], day: string, metric: 'msgs' | 'tokens'): number[] {
  const out = new Array<number>(24).fill(0);
  for (const r of rows) {
    if (r.day !== day || r.hour < 0 || r.hour > 23) continue;
    out[r.hour] += metric === 'msgs' ? r.msgs : r.input + r.output + r.cacheWrite + r.cacheRead;
  }
  return out;
}
