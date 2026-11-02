import { RotateCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

export interface Limits {
  status: 'ok' | 'expired' | 'unavailable' | 'rate-limited' | 'failed' | 'signed-out';
  plan: string | null; account: string | null;
  session: { usedPercent: number; resetsAt: string | number } | null;
  weekly: { usedPercent: number; resetsAt: string | number } | null;
  updatedAt: number | null;
}

const FAILED: Limits = { status: 'failed', plan: null, account: null, session: null, weekly: null, updatedAt: null };

export function useLimits() {
  const [limits, setLimits] = useState<Limits | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (refresh = false) => {
    if (refresh) setBusy(true);
    try {
      const res = await fetch(refresh ? 'api/limits?refresh=1' : 'api/limits');
      setLimits(res.ok ? await res.json() as Limits : l => l ?? FAILED);
    } catch { setLimits(l => l ?? FAILED); }
    finally { if (refresh) setBusy(false); }
  }, []);
  useEffect(() => {
    void load();
    const timer = setInterval(() => { if (!document.hidden) void load(); }, 60_000);
    return () => clearInterval(timer);
  }, [load]);
  return { limits, busy, load };
}

/** A trigger button with a popover above it. Escape and outside click close it and return focus to the trigger. */
export function Pop({ testId, popId, label, trigger, children }: {
  testId: string; popId: string; label: string; trigger: ReactNode; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus(); } };
    document.addEventListener('pointerdown', down);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('keydown', key); };
  }, [open]);
  return <div ref={root} className="aw-sb-pop">
    <button ref={btn} type="button" data-testid={testId} className="aw-sb-btn" aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(o => !o)}>{trigger}</button>
    {open && <div role="dialog" aria-label={label} data-testid={popId} className="aw-sb-popover">{children}</div>}
  </div>;
}

export function untilReset(at: string | number | undefined, now: number): string {
  const ms = (typeof at === 'number' ? (at < 1e12 ? at * 1000 : at) : Date.parse(at ?? '')) - now;
  if (!Number.isFinite(ms)) return '';
  const m = Math.max(0, Math.floor(ms / 60_000));
  const d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60);
  return d ? `${d}d ${h}h` : `${h}h ${m % 60}m`;
}

const MESSAGES: Record<string, string> = {
  expired: 'Your Claude sign-in has expired. Run claude to sign in again, then refresh.',
  unavailable: 'Usage is not available for this account.',
  failed: 'Usage could not be loaded. Try refresh in a moment.',
  'rate-limited': 'Anthropic is rate limiting usage checks. Try refresh in a few minutes.',
  'signed-out': 'Not signed in to Claude Code on this machine.',
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function UsageMeter({ limits, now, onRefresh, busy }: { limits: Limits | null; now: number; onRefresh: () => void; busy: boolean }) {
  const w = limits?.status === 'ok' ? limits.weekly : null;
  const used = w ? Math.min(100, Math.max(0, Math.round(w.usedPercent))) : null;
  const left = used === null ? null : 100 - used;
  const reset = w ? untilReset(w.resetsAt, now) : '';
  const age = limits?.updatedAt ? Math.max(1, Math.round((now - limits.updatedAt) / 60_000)) : null;
  const who = [limits?.account && 'Default account', limits?.plan && cap(limits.plan), limits?.account].filter(Boolean).join(' · ');
  return <>
    <Pop testId="usage-button" popId="usage-bubble" label="Claude Code usage" trigger={<>
      <span className="aw-sb-meter" aria-hidden><span style={{ width: `${left ?? 0}%` }} /></span>
      <span>{left === null ? 'Usage' : `${left}% ${reset}`}</span></>}>
      <h2 className="aw-sb-title">Claude Code usage</h2>
      <p className="aw-sb-sub">{age !== null ? `Updated ${age}m ago` : 'Not updated yet'}</p>
      {who && <p className="aw-sb-sub">{who}</p>}
      {left !== null ? <div className="aw-sb-card">
        <div className="aw-sb-row"><strong>Weekly limit</strong><span>{left}% remaining</span></div>
        <div className="aw-sb-bar" role="progressbar" aria-label="Weekly limit remaining" aria-valuemin={0} aria-valuemax={100} aria-valuenow={left}><span style={{ width: `${left}%` }} /></div>
        <div className="aw-sb-row aw-sb-sub"><span>{used}% used</span><span>Resets in {reset}</span></div>
      </div> : <p className="aw-sb-note">{limits ? MESSAGES[limits.status] ?? MESSAGES.failed : 'Loading usage…'}</p>}
    </Pop>
    <button type="button" data-testid="usage-refresh" className="aw-sb-btn aw-sb-icon" aria-label="Refresh usage" title="Refresh usage" disabled={busy} onClick={onRefresh}>
      <RotateCw size={14} aria-hidden className={busy ? 'aw-sb-spin' : ''} />
    </button>
  </>;
}
