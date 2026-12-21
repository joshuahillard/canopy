import { STATUS_LABEL, exact, rel, ruleOf } from './types';
import type { Card, CardExtra, Filters, SrcKey, StatusFilter } from './types';

export const SRC_KEYS: SrcKey[] = ['launchd', 'vercel', 'lake', 'dataset', 'cloud'];
export const SRC_LABEL: Record<SrcKey, string> = { launchd: 'launchd', vercel: 'vercel', lake: 'data lake', dataset: 'dataset', cloud: 'cloud agent' };
/** Source name for display: Windows jobs come from Task Scheduler and share the launchd key. */
export const srcLabel = (k: SrcKey, cards: Card[]) =>
  k === 'launchd' && cards.some((c) => c.kind === 'job' && c.source === 'Task Scheduler') ? 'Task Scheduler' : SRC_LABEL[k];
export type Bucket = 'attention' | 'running' | 'ok' | 'other';
const STATUSES: StatusFilter[] = ['all', 'attention', 'running', 'ok', 'other'];
export interface Group { key: string; title: string; cards: Card[] }

export function readFilters(p: URLSearchParams): Filters {
  const status = p.get('status') as StatusFilter;
  const src = p.get('src') as SrcKey;
  return { status: STATUSES.includes(status) ? status : 'all', src: SRC_KEYS.includes(src) ? src : null, q: p.get('q') ?? '' };
}

export function srcOf(c: Card): SrcKey {
  switch (c.kind) {
    case 'job': return 'launchd';
    case 'dashboard': return 'vercel';
    case 'lake': return 'lake';
    case 'dataset': return 'dataset';
    case 'cloud': return 'cloud';
    default: return c.source === 'launchd' ? 'launchd' : 'cloud';
  }
}

export const isSnoozed = (c: Card, now = Date.now()) => (c.snoozedUntil ?? 0) > now;

export function bucketOf(c: Card, now = Date.now()): Bucket {
  if (isSnoozed(c, now)) return 'ok';
  if (c.red || c.status === 'late') return 'attention';
  return c.status === 'running' ? 'running' : c.status === 'ok' ? 'ok' : 'other';
}

const hasText = (c: Card, q: string) => !q.trim() || [c.name, c.source, c.detail].some((s) => s.toLowerCase().includes(q.trim().toLowerCase()));
export const filterCards = (cards: Card[], f: { status?: StatusFilter; src?: SrcKey | null; q: string }) =>
  cards.filter((c) => (!f.status || f.status === 'all' || bucketOf(c) === f.status) && (!f.src || srcOf(c) === f.src) && hasText(c, f.q));

/** All is the sum of the four buckets, so the chips always add up. */
export function statusCounts(cards: Card[], f: Filters): Record<StatusFilter, number> {
  const base = filterCards(cards, { src: f.src, q: f.q });
  const n = (b: Bucket) => base.filter((c) => bucketOf(c) === b).length;
  const counts = { attention: n('attention'), running: n('running'), ok: n('ok'), other: n('other') };
  return { all: counts.attention + counts.running + counts.ok + counts.other, ...counts };
}

export function srcCounts(cards: Card[], f: Filters): Record<SrcKey, number> {
  const base = filterCards(cards, { status: f.status, q: f.q });
  return Object.fromEntries(SRC_KEYS.map((k) => [k, base.filter((c) => srcOf(c) === k).length])) as Record<SrcKey, number>;
}

export const groupBySource = (cards: Card[]): Group[] =>
  SRC_KEYS.map((k) => ({ key: k, title: srcLabel(k, cards), cards: cards.filter((c) => srcOf(c) === k) })).filter((g) => g.cards.length);

/** Next id in the list, clamped at the ends; no current (or an unknown one) lands on the first. */
export function moveSel(ids: string[], current: string | null, delta: number): string | null {
  if (!ids.length) return null;
  const at = current == null ? -1 : ids.indexOf(current);
  return ids[Math.min(ids.length - 1, Math.max(0, at < 0 ? 0 : at + delta))];
}

// Hyphens, underscores, dots and slashes count as spaces, so "work-memory-guard" matches "Work Memory Guard".
const words = (t: string) => t.toLowerCase().replace(/[-_./]+/g, ' ').trim();
const nameIn = (name: string, ...texts: string[]) => {
  const n = words(name);
  return n.length >= 4 && texts.some((t) => words(t).includes(n));
};

export const relatedNotes = (card: Card, nodes: [string, number, string][], limit = 5) =>
  nodes.filter(([path, , title]) => nameIn(card.name, path, title)).slice(0, limit).map(([path, , title]) => ({ path, title }));

/** The card a vault note is about (longest matching card name wins), for the graph tab's link back. */
export function infraCardFor(note: { path: string; title: string }, cards: Card[]): string | null {
  const hits = cards.filter((c) => nameIn(c.name, note.path, note.title)).sort((a, b) => b.name.length - a.name.length);
  return hits[0]?.id ?? null;
}

/** The one needs-attention number: header, chip, Systems tab and sidebar all read this. */
export const infraAttentionCount = (cards: Card[], now = Date.now()) => cards.filter((c) => bucketOf(c, now) === 'attention').length;

const PLURAL: Record<SrcKey, [string, string]> = { launchd: ['job', 'jobs'], vercel: ['dashboard', 'dashboards'], lake: ['lake source', 'lake sources'], dataset: ['dataset', 'datasets'], cloud: ['cloud agent', 'cloud agents'] };

/** Header line. Kinds are grouped with srcOf, so each count equals its source chip. */
export function subtitle(cards: Card[], now = Date.now()): string {
  const what = SRC_KEYS.map((k) => [cards.filter((c) => srcOf(c) === k).length, ...PLURAL[k]] as const)
    .filter(([n]) => n > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`).join(', ') || 'Nothing read yet';
  const bad = infraAttentionCount(cards, now);
  return `${what} · ${bad === 0 ? 'all clear' : `${bad} ${bad === 1 ? 'needs' : 'need'} attention`}`;
}

/** How many cadences have passed since the last run. Null when either is unknown. */
export const overdue = (c: Card, now: number): number | null =>
  c.lastRunAt == null || !c.cadenceSec ? null : (now - c.lastRunAt) / 1000 / c.cadenceSec;

function span(ms: number): string {
  const m = Math.floor(Math.max(0, ms) / 60000);
  return m < 60 ? `${m} m` : m < 2880 ? `${Math.floor(m / 60)} h ${m % 60} m` : `${Math.floor(m / 1440)} d ${Math.floor(m / 60) % 24} h`;
}

/** "Late 3 h 12 m" (time past the expected next run) or "Failed 2 h ago". Null when the card is fine. */
export function sinceText(c: Card, now: number): string | null {
  if (c.red || c.status === 'failed') return c.lastRunAt == null ? 'Failed' : `Failed ${rel(c.lastRunAt, now)}`;
  if (c.status !== 'late') return null;
  if (c.lastRunAt == null) return 'Late';
  return `Late ${span(now - c.lastRunAt - (c.cadenceSec ?? 0) * 1000)}`;
}

const tail = (t: CardExtra['stdout']) => (t?.exists && t.lines.length ? t.lines.slice(-40).join('\n') : '(empty)');

export function fixPrompt(c: Card, x: CardExtra | null): string {
  return [
    `Systems card: ${c.name} (${c.kind})`,
    `Status: ${STATUS_LABEL[c.status]}. ${ruleOf(c)}`,
    `Last exit: ${c.kind === 'cloud' ? 'unknown' : c.detail.replace(/^Last exit:?\s*/i, '') || 'unknown'}`,
    `Last run: ${c.lastRunAt == null ? (c.kind === 'cloud' ? 'unknown' : 'never') : exact(c.lastRunAt)}`,
    ...(c.kind === 'cloud' ? [`Diagnostic: ${c.detail}`] : []),
    `Schedule: ${x?.schedule ?? c.cadence ?? 'unknown'}`,
    `Plist: ${x?.plistPath ?? 'n/a'}`,
    `Last 40 lines of stdout:\n${tail(x?.stdout ?? null)}`,
    `Last 40 lines of stderr:\n${tail(x?.stderr ?? null)}`,
    'Read the plist, the script it runs and these logs, then propose a fix. Change nothing before I approve it.',
  ].join('\n');
}
