import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Pause, Play, SkipForward } from 'lucide-react';
import { IconButton } from '../ui';

const STEP_MS = 160;

/** Total activity per day: the sum of every node's column in the sparse act rows. */
export function histogram(act: number[][], days: number): number[] {
  const out = new Array<number>(days).fill(0);
  for (const row of act) for (let d = 0; d < days; d++) out[d] += row[d + 1] || 0;
  return out;
}

const dayDate = (start: string, d: number) => {
  const t = new Date(`${start}T12:00:00`);
  t.setDate(t.getDate() + d);
  return t;
};
export const dayLabel = (start: string, d: number, opts: Intl.DateTimeFormatOptions) => dayDate(start, d).toLocaleDateString('en-US', opts);

/** The next scrubber day: null means Now, and stepping past the last day lands there. */
export const nextDay = (day: number | null, days: number): number | null => {
  const n = day === null ? 0 : day + 1;
  return n >= days ? null : n;
};

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduced;
}

export interface ScrubberProps { start: string; days: number; hist: number[]; day: number | null; onDay: (d: number | null) => void; onPlayingChange?: (p: boolean) => void }

export function Scrubber({ start, days, hist, day, onDay, onPlayingChange }: ScrubberProps) {
  const reduced = useReducedMotion();
  const [playing, setPlaying] = useState(false);
  const dayRef = useRef(day);
  dayRef.current = day;
  const playingCb = useRef(onPlayingChange);
  playingCb.current = onPlayingChange;
  useEffect(() => { playingCb.current?.(playing); }, [playing]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    const frame = (t: number) => {
      if (t - last >= STEP_MS) {
        last = t;
        const n = nextDay(dayRef.current, days);
        onDay(n);
        if (n === null) { setPlaying(false); return; }
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [playing, days, onDay]);

  const max = Math.max(1, ...hist);
  const pos = day === null ? days : day;
  const onPlay = () => {
    if (reduced) { onDay(nextDay(day, days)); return; }
    if (playing) { setPlaying(false); return; }
    if (day === null || day >= days - 1) onDay(0);
    setPlaying(true);
  };
  const shown = day ?? days - 1;
  const title = dayLabel(start, shown, { weekday: 'short', month: 'short', day: 'numeric' });
  const sub = `Day ${shown + 1} of ${days}`;
  const label = reduced ? 'Step forward one day' : playing ? 'Pause' : 'Play';
  return (
    <div className="wg-scrub cg-glass">
      <IconButton icon={reduced ? SkipForward : playing ? Pause : Play} label={label} onClick={onPlay} />
      <div className="wg-when"><b>{title}</b><span>{sub}</span></div>
      <span className="wg-ends">{dayLabel(start, 0, { month: 'short', day: 'numeric' })}</span>
      <div className="wg-track" style={{ '--p': pos / days } as CSSProperties}>
        <div className="wg-hist" aria-hidden>
          {hist.map((v, i) => <i key={i} className={day !== null && i <= day ? 'is-past' : ''} style={{ height: `${Math.max(4, (v / max) * 100)}%` }} />)}
        </div>
        <div className="wg-rail" aria-hidden><u /></div>
        <input
          type="range" min={0} max={days} step={1} value={pos}
          aria-label="Day" aria-valuetext={title}
          onChange={(e) => { setPlaying(false); const v = Number(e.target.value); onDay(v >= days ? null : v); }}
        />
      </div>
      <span className="wg-ends">Now</span>
    </div>
  );
}
