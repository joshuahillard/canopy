export interface Semver { major: number; minor: number; patch: number; pre: string }

export function parseSemver(v: string): Semver | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(v.trim());
  return m ? { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ?? '' } : null;
}

/** Negative, zero or positive like a sort comparator; null when either side is not semver. */
export function compareSemver(a: string, b: string): number | null {
  const x = parseSemver(a), y = parseSemver(b);
  if (!x || !y) return null;
  for (const k of ['major', 'minor', 'patch'] as const) if (x[k] !== y[k]) return x[k] - y[k];
  if (x.pre === y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  const xs = x.pre.split('.'), ys = y.pre.split('.');
  for (let i = 0; i < Math.max(xs.length, ys.length); i++) {
    const p = xs[i], q = ys[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    const pn = /^\d+$/.test(p), qn = /^\d+$/.test(q);
    if (pn && qn) { if (+p !== +q) return +p - +q; }
    else if (pn !== qn) return pn ? -1 : 1;
    else if (p !== q) return p < q ? -1 : 1;
  }
  return 0;
}

export function isNewer(candidate: string, current: string): boolean {
  const c = compareSemver(candidate, current);
  return c !== null && c > 0;
}

// A Mac or PC with no record yet saw notes up to 0.2.3, so it gets every version after that once.
const FIRST_SINCE = '0.2.3';

/** What's new covers every version after the last one whose notes were closed, however the app was installed.
 *  A fresh install (no record, tour not done) records the running version and shows nothing. */
export function whatsNew(running: string | null, seen: string | null, tourDone: boolean): { show: string | null; since: string | null; record: string | null } {
  if (!running) return { show: null, since: null, record: null };
  if (seen) return isNewer(running, seen) ? { show: running, since: seen, record: null } : { show: null, since: null, record: null };
  return tourDone ? { show: running, since: FIRST_SINCE, record: null } : { show: null, since: null, record: running };
}

export type AppUpdateState =
  | { status: 'idle' }
  | { status: 'updating' }
  | { status: 'stalled' };

export type AppUpdateEvent = 'start' | 'timeout' | 'retry';

export function nextAppUpdate(s: AppUpdateState, e: AppUpdateEvent): AppUpdateState {
  if (e === 'start' || e === 'retry') return s.status === 'updating' ? s : { status: 'updating' };
  return s.status === 'updating' ? { status: 'stalled' } : s;
}

// Section labels in note-format notes (### New, ### Fixed) are not a summary; the first real line is.
const SECTIONS = /^(new|changed|fixed|improved|removed)$/i;

export function firstLine(text: string | undefined): string {
  return (text ?? '').split('\n').map(l => l.replace(/^[#>*\-\s]+/, '').trim()).find(l => l && !SECTIONS.test(l)) ?? '';
}

/** Harness updates the user has not dismissed. A dismissal is per harness and version, so a newer version shows again. */
export function visibleHarness<T extends { id: string; latest: string }>(updates: T[], dismissed: string[]): T[] {
  return updates.filter((u) => !dismissed.includes(`${u.id}@${u.latest}`));
}
