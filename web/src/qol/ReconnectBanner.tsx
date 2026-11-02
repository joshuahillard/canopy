import { useEffect, useRef, useState } from 'react';
import { CircleCheck, RefreshCw, WifiOff } from 'lucide-react';
import { useServerStatus } from '../useLive';

const SHOW_AFTER_MS = 2500;
const PROBE_MS = [2000, 4000, 8000, 15000];

/** useLive reconnects when the page turns visible, so a synthetic visibilitychange is a "reconnect now". */
const reconnectNow = () => { if (!document.hidden) document.dispatchEvent(new Event('visibilitychange')); };

async function serverUp(): Promise<boolean> {
  try { return (await fetch('/healthz', { cache: 'no-store', signal: AbortSignal.timeout(3000) })).ok; } catch { return false; }
}

/**
 * A banner when live updates drop. It probes the server with backoff, reconnects as soon as the
 * server answers, says whether the server or only the stream is down, and confirms when it is back.
 */
export function ReconnectBanner({ connected }: { connected: boolean }) {
  const status = useServerStatus();
  const statusRef = useRef(status);
  statusRef.current = status;
  const down = !connected && status !== 'paused';
  const [shown, setShown] = useState(false);
  const [back, setBack] = useState(false);
  const [server, setServer] = useState<'unknown' | 'up' | 'down'>('unknown');
  const [nextIn, setNextIn] = useState(0);
  const attempt = useRef(0);
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!down) {
      // Paused (hidden tab) is not a recovery; only a live stream earns "Back online".
      if (shown) { setShown(false); attempt.current = 0; if (connected) setBack(true); }
      return;
    }
    setBack(false);
    const t = setTimeout(() => setShown(true), SHOW_AFTER_MS);
    return () => clearTimeout(t);
  }, [down]);
  useEffect(() => {
    if (!back) return;
    const t = setTimeout(() => setBack(false), 2500);
    return () => clearTimeout(t);
  }, [back]);

  useEffect(() => {
    if (!shown) return;
    let timer: ReturnType<typeof setTimeout>;
    let tick: ReturnType<typeof setInterval>;
    let dead = false;
    const probe = async () => {
      const up = await serverUp();
      if (dead) return;
      setServer(up ? 'up' : 'down');
      // While useLive is already opening a stream it shows Loading; poking it then would only stall that.
      if (up && statusRef.current !== 'loading') reconnectNow();
      const wait = PROBE_MS[Math.min(attempt.current++, PROBE_MS.length - 1)];
      const at = Date.now() + wait;
      setNextIn(Math.ceil(wait / 1000));
      clearInterval(tick);
      tick = setInterval(() => setNextIn(Math.max(0, Math.ceil((at - Date.now()) / 1000))), 500);
      timer = setTimeout(probe, wait);
    };
    void probe();
    return () => { dead = true; clearTimeout(timer); clearInterval(tick); };
  }, [shown, round]);

  if (back && !shown) return <div role="status" className="aw-reconnect is-back"><CircleCheck size={14} aria-hidden />Back online. Live updates resumed.</div>;
  if (!shown) return null;
  const message = server === 'down'
    ? 'Canopy server is not responding.'
    : server === 'up' ? 'Live updates dropped. Reconnecting.' : 'Lost connection to Canopy.';
  return <div role="status" aria-live="polite" className="aw-reconnect">
    <WifiOff size={14} aria-hidden className="shrink-0 text-[var(--waiting)]" />
    <span>{message}</span>
    {nextIn > 0 && <span className="tabular-nums text-text-3">Retrying in {nextIn}s</span>}
    <button type="button" className="aw-reconnect-btn" onClick={() => { attempt.current = 0; setRound((r) => r + 1); }}>
      <RefreshCw size={13} aria-hidden />Retry now
    </button>
  </div>;
}
