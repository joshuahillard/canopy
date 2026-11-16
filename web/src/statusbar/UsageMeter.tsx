import { RotateCw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { maskEmail } from '../connectors/accounts';
import { usageMeterRows } from '../settings/accountUsage';

export interface Limits {
  status: 'ok' | 'expired' | 'unavailable' | 'rate-limited' | 'failed' | 'signed-out';
  provider?: 'claude' | 'codex'; auth?: string | null; plan: string | null; account: string | null;
  session: { usedPercent: number; resetsAt: string | number | null } | null;
  weekly: { usedPercent: number; resetsAt: string | number | null } | null;
  updatedAt: number | null;
}

const FAILED: Limits = { status: 'failed', plan: null, account: null, session: null, weekly: null, updatedAt: null };

/** account: a connector account id, undefined for the default Claude account, null when the chat's provider reports no limits. */
export function useLimits(account?: string | null) {
  const [limits, setLimits] = useState<Limits | null>(null);
  const [busy, setBusy] = useState(false);
  const current = useRef(account);
  current.current = account;
  const load = useCallback(async (refresh = false) => {
    if (account === null) { setLimits({ ...FAILED, status: 'unavailable' }); return; }
    if (refresh) setBusy(true);
    try {
      const q = [refresh && 'refresh=1', account && `account=${encodeURIComponent(account)}`].filter(Boolean).join('&');
      const res = await fetch(q ? `api/limits?${q}` : 'api/limits');
      if (current.current !== account) return;
      setLimits(res.ok ? await res.json() as Limits : l => l ?? FAILED);
    } catch { if (current.current === account) setLimits(l => l ?? FAILED); }
    finally { if (refresh) setBusy(false); }
  }, [account]);
  useEffect(() => {
    setLimits(null);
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
    <button ref={btn} type="button" data-testid={testId} className="aw-sb-btn" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(o => !o)}>{trigger}</button>
    {open && <div role="dialog" aria-label={label} data-testid={popId} className="aw-sb-popover">{children}</div>}
  </div>;
}

const resetMs = (at: string | number | null | undefined) => (typeof at === 'number' ? (at < 1e12 ? at * 1000 : at) : Date.parse(at ?? ''));

/** The clock time a window opens again: "3:40 PM" today, "Thu 9:00 AM" on another day. */
export function resetClock(at: string | number | null | undefined, now: number): string {
  const ms = resetMs(at);
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const sameDay = d.toDateString() === new Date(now).toDateString();
  return d.toLocaleTimeString([], { ...(sameDay ? {} : { weekday: 'short' }), hour: 'numeric', minute: '2-digit' });
}

export function untilReset(at: string | number | null | undefined, now: number): string {
  const ms = resetMs(at) - now;
  if (!Number.isFinite(ms)) return '';
  const m = Math.max(0, Math.floor(ms / 60_000));
  const d = Math.floor(m / 1440), h = Math.floor(m % 1440 / 60);
  return d ? `${d}d ${h}h` : `${h}h ${m % 60}m`;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type MeterWin = { name: string; used: number | null; left: number | null; reset: string; clock: string };

/** First window with a reported limit drives the status-bar meter; all-null means show the status note, not empty cards. */
export function meterTriggerWin(wins: MeterWin[]) {
  return wins.find((w) => w.left !== null) ?? wins[0];
}

export function meterWinsAllNull(wins: MeterWin[]) {
  return wins.length > 0 && wins.every((w) => w.left === null);
}

export function UsageMeter({ limits, now, onRefresh, busy, mask = false, provider = 'Claude Code' }: { limits: Limits | null; now: number; onRefresh: () => void; busy: boolean; mask?: boolean; provider?: string }) {
  const messages: Record<string, string> = {
    expired: `Your ${provider} sign-in has expired. Sign in again, then refresh.`,
    unavailable: 'Usage is not available for this account.',
    failed: 'Usage could not be loaded. Try refresh in a moment.',
    'rate-limited': 'Usage checks are rate limited. Try refresh in a few minutes.',
    'signed-out': `Not signed in to ${provider} on this machine.`,
  };
  const wins = limits?.status === 'ok' ? usageMeterRows(limits).map(({ name, w }) => {
    if (!w) return { name, used: null as number | null, left: null as number | null, reset: '', clock: '' };
    const used = Math.min(100, Math.max(0, Math.round(w.usedPercent)));
    return { name, used, left: 100 - used, reset: untilReset(w.resetsAt, now), clock: resetClock(w.resetsAt, now) };
  }) : [];
  const age = limits?.updatedAt ? Math.max(1, Math.round((now - limits.updatedAt) / 60_000)) : null;
  const who = [limits?.plan && `${cap(limits.plan)} plan`, limits?.account].filter(Boolean).join(' · ');
  const whoShown = mask ? maskEmail(who) : who;
  const trigger = meterTriggerWin(wins);
  const allNull = meterWinsAllNull(wins);
  return <>
    <Pop testId="usage-button" popId="usage-bubble" label={`${provider} usage`} trigger={<>
      <span className="aw-sb-meter" aria-hidden><span style={{ width: `${trigger?.left ?? 0}%` }} /></span>
      <span>{wins.length ? wins.map((m) => {
        if (m.left === null) return `${m.name === 'Weekly' ? 'Wk' : m.name} —`;
        return `${m.name === 'Weekly' ? 'Wk' : m.name} ${m.left}% left`;
      }).join(' · ') : 'Usage'}</span></>}>
      <h2 className="aw-sb-title">{provider} usage</h2>
      <p className="aw-sb-sub">{age !== null ? `Updated ${age}m ago` : 'Not updated yet'}</p>
      {whoShown && <p className="aw-sb-sub">{whoShown}</p>}
      {wins.length && !allNull ? wins.map((m) => m.left === null ? <div key={m.name} className="aw-sb-card">
        <div className="aw-sb-row"><strong>{m.name === 'Weekly' ? 'This week' : 'This 5 hour session'}</strong><span className="text-text-2">Not reported yet</span></div>
      </div> : <div key={m.name} className="aw-sb-card">
        <div className="aw-sb-row"><strong>{m.name === 'Weekly' ? 'This week' : 'This 5 hour session'}</strong><span>{m.left}% left</span></div>
        <div className="aw-sb-bar" role="progressbar" aria-label={`${m.name} limit remaining`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={m.left}><span style={{ width: `${m.left}%` }} /></div>
        <div className="aw-sb-row aw-sb-sub"><span>{m.used}% used</span><span>{m.reset ? `Resets ${m.clock} (in ${m.reset})` : 'Reset time unavailable'}</span></div>
      </div>) : <p className="aw-sb-note">{limits ? messages[limits.status] ?? messages.failed : 'Loading usage…'}</p>}
      {wins.some((m) => m.left !== null) && <p className="aw-sb-note">
        {wins.every((m) => m.left !== null)
          ? 'Both limits count every message. A window starts full again at its reset time.'
          : 'Counted limits start full again at their reset time. A missing window is not reported yet.'}
      </p>}
    </Pop>
    <button type="button" data-testid="usage-refresh" className="aw-sb-btn aw-sb-icon" aria-label="Refresh usage" title="Refresh usage" disabled={busy} onClick={onRefresh}>
      <RotateCw size={14} aria-hidden className={busy ? 'aw-sb-spin' : ''} />
    </button>
  </>;
}
