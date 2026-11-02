import { useEffect, useRef, useState } from 'react';
import { useServerStatus } from './useLive';

const pad = (n: number) => String(n).padStart(2, '0');

export function StatusStrip(p: { connected: boolean; clock: number }) {
  const d = new Date(p.clock);
  const status = useServerStatus();
  const label = status === 'loading' ? 'Loading server data...' : status === 'offline' ? 'Server cannot be reached' : status === 'paused' ? 'Updates paused' : p.connected ? 'Live' : 'Live updates reconnecting';
  const [announce, setAnnounce] = useState('');
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (last.current !== null && last.current !== label) setAnnounce(label);
    last.current = label;
  }, [label]);

  return (
    <div className="flex items-center gap-2 text-xs tabular-nums text-text-3">
      <span role="status" aria-live="polite" className="sr-only">{announce}</span>
      <span aria-hidden="true" className="inline-block size-1.5 rounded-full"
        style={{ background: p.connected ? 'var(--done)' : 'var(--stale)' }} />
      <span>{label}</span>
      <span className="ml-auto">{pad(d.getHours())}:{pad(d.getMinutes())}</span>
    </div>
  );
}
