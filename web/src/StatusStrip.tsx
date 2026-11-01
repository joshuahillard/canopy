import { useEffect, useRef, useState } from 'react';

const pad = (n: number) => String(n).padStart(2, '0');

export function StatusStrip(p: { connected: boolean; clock: number }) {
  const d = new Date(p.clock);
  const [announce, setAnnounce] = useState('');
  const last = useRef<boolean | null>(null);
  useEffect(() => {
    if (last.current !== null && last.current !== p.connected) setAnnounce(p.connected ? 'Live' : 'Offline');
    last.current = p.connected;
  }, [p.connected]);

  return (
    <div className="flex items-center gap-2 text-xs tabular-nums text-text-3">
      <span role="status" aria-live="polite" className="sr-only">{announce}</span>
      <span aria-hidden="true" className="inline-block size-1.5 rounded-full"
        style={{ background: p.connected ? 'var(--done)' : 'var(--stale)' }} />
      <span>{p.connected ? 'Live' : 'Offline'}</span>
      <span className="ml-auto">{pad(d.getHours())}:{pad(d.getMinutes())}</span>
    </div>
  );
}
