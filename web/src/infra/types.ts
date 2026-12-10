export type Status = 'ok' | 'running' | 'late' | 'failed' | 'unknown' | 'not-connected';
export type Kind = 'job' | 'cloud' | 'dashboard' | 'lake' | 'dataset' | 'gap';
export interface Run { at: number; status: string; note?: string }
export interface Card {
  id: string; kind: Kind; name: string; source: string; status: Status; red: boolean; detail: string; fix?: string;
  lastRunAt: number | null; cadence: string | null; link: string | null; runs: Run[];
  snoozedUntil?: number | null; paused?: boolean; cadenceSec?: number | null;
}
export type ActionKey = 'run' | 'pause' | 'resume' | 'refresh' | 'snooze' | 'unsnooze';
export interface ActionResult { ok: boolean; action: ActionKey; error?: string; snoozedUntil?: number }
export interface SourceNote { source: string; ok: boolean; note?: string }
export interface WmDay { date: string; total: number; commits: number; sessions: number }
/** /api/infra/card: what the list payload does not carry. Log tails and schedule are for launchd jobs; other kinds get nulls. */
export interface LogTail { path: string; exists: boolean; lines: string[] }
export interface CardExtra { id: string; schedule: string | null; nextRunAt: number | null; plistPath: string | null; stdout: LogTail | null; stderr: LogTail | null }
export const hasLines = (t: LogTail | null | undefined): t is LogTail => !!t && (t.exists || t.lines.length > 0);
export const logOf = (x: CardExtra | null) => [x?.stdout, x?.stderr].find(hasLines);
/** /api/infra/day: one Work Memory day, receipts grouped by session. Never carries intent or outcome text. */
export interface DaySession { session: string; source: string; repo: string | null; receipts: number; commits: number; firstAt: number; lastAt: number }
export interface DayData { date: string; sessions: DaySession[]; note?: string }
/** Systems filters, read from the URL (status, src, q). */
export type StatusFilter = 'all' | 'attention' | 'running' | 'ok';
export type SrcKey = 'launchd' | 'vercel' | 'lake' | 'dataset' | 'cloud';
export interface Filters { status: StatusFilter; src: SrcKey | null; q: string }
export interface Infra { generatedAt: number; cards: Card[]; sources: SourceNote[]; workMemory: WmDay[] }

export const STATUS_LABEL: Record<Status, string> = { ok: 'Ok', running: 'Running', late: 'Late', failed: 'Failed', unknown: 'Unknown', 'not-connected': 'Not connected' };
export const RUN_CELLS = 14;

/** Card and run statuses from any source (cloud says success, a dashboard says OK) down to the six this page draws. */
export function statusOf(s: string): Status {
  const v = s.toLowerCase();
  if (v === 'ok' || v === 'success' || v === 'updated') return 'ok';
  if (v === 'running') return 'running';
  if (v === 'late' || v === 'partial') return 'late';
  if (v === 'failed' || v === 'error' || v === 'stale') return 'failed';
  if (v === 'not-connected') return 'not-connected';
  return 'unknown';
}

const needsAttention = (c: Card) => c.red || c.status === 'late';
const rank = (c: Card) => (c.red ? 0 : c.status === 'late' ? 1 : 2);

/** Board order: red, then late, then the rest. */
export const boardOrder = (cards: Card[]) => [...cards].sort((a, b) => rank(a) - rank(b));

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
export function subtitle(cards: Card[]): string {
  const n = (f: (c: Card) => boolean) => cards.filter(f).length;
  const parts = [
    [n((c) => c.kind === 'job'), 'job', 'jobs'], [n((c) => c.kind === 'dashboard'), 'dashboard', 'dashboards'],
    [n((c) => c.kind === 'lake'), 'lake source', 'lake sources'], [n((c) => c.kind === 'dataset'), 'dataset', 'datasets'],
    [n((c) => c.kind === 'cloud'), 'cloud agent', 'cloud agents'],
  ] as const;
  const what = parts.filter(([k]) => k > 0).map(([k, one, many]) => plural(k, one, many)).join(', ') || 'Nothing read yet';
  const bad = n(needsAttention);
  return `${what} · ${bad === 0 ? 'all clear' : `${bad} ${bad === 1 ? 'needs' : 'need'} attention`}`;
}

/** The rule that put a card in its state, in words. */
export function ruleOf(c: Card): string {
  if (c.paused) return 'Paused: the job will not run on its schedule until resumed.';
  const k = c.kind;
  switch (c.status) {
    case 'failed': return k === 'job' ? 'Red: the last run exited with a non-zero code.'
      : k === 'dashboard' ? 'Red: the newest snapshot event in the last 24 hours did not finish OK or UPDATED.'
      : k === 'lake' ? 'Red: the lake freshness state is stale or failed.'
      : k === 'dataset' ? 'Red: the newest snapshot is older than twice the usual gap between snapshots.'
      : 'Red: the last run failed.';
    case 'late': return k === 'job' ? 'Late: no run within twice its cadence.'
      : k === 'dashboard' ? 'Late: no snapshot event in the last 24 hours.'
      : k === 'lake' ? 'Late: the lake source reports partial freshness.'
      : 'Late: older than expected.';
    case 'running': return 'Running now.';
    case 'not-connected': return 'Not connected: Canopy has no way to read this yet.';
    case 'unknown': return k === 'job' ? 'Never run: the job has no log file yet.' : 'Nothing to read yet.';
    default: return 'Ok: the last run finished inside its cadence.';
  }
}

/** The newest 14 runs, oldest first. */
export const runCells = (c: Card): Run[] => [...c.runs].sort((a, b) => a.at - b.at).slice(-RUN_CELLS);

export function rel(ms: number | null, now: number): string {
  if (ms == null) return 'Never';
  const s = Math.max(0, now - ms) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}
export const exact = (ms: number) => new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

export const workMemoryNote = (sources: SourceNote[]) => sources.find((s) => !s.ok && /work.?memory|receipt/i.test(s.source));
