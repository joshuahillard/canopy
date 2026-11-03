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

export interface PendingUpdate { from: string; to: string }

export function parsePending(raw: string | null): PendingUpdate | null {
  if (!raw) return null;
  try {
    const o = JSON.parse(raw);
    return typeof o?.from === 'string' && typeof o?.to === 'string' ? { from: o.from, to: o.to } : null;
  } catch { return null; }
}

/** After a restart: a pending update whose target is now running becomes the "updated to" notice. */
export function resolvePending(pending: PendingUpdate | null, running: string | null): { updatedTo: string | null; clearPending: boolean } {
  if (pending && running && pending.to === running) return { updatedTo: running, clearPending: true };
  return { updatedTo: null, clearPending: false };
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
