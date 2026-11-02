import { Pause, Play } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

const MAX_TICKS = 200;
const STEP_MS = 125;

export const clockTime = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export const smallButton = 'inline-flex h-7 shrink-0 items-center justify-center rounded-[6px] text-text-2 hover:bg-hover hover:text-text focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--focus-ring)]';

/** Replay control. `at` undefined means live. */
export function Scrubber({ start, end, moments, at, onChange }: {
  start: number; end: number; moments: number[]; at: number | undefined; onChange: (at: number | undefined) => void;
}) {
  const [playing, setPlaying] = useState(false);
  const atRef = useRef(at);
  atRef.current = at;
  const span = Math.max(1, end - start);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      const current = atRef.current ?? start;
      const next = moments.find(m => m > current);
      if (next === undefined || next >= end) { setPlaying(false); onChange(undefined); return; }
      onChange(next);
    }, STEP_MS);
    return () => clearInterval(timer);
  }, [playing, moments, start, end, onChange]);

  const ticks = useMemo(() => {
    const inRange = moments.filter(m => m >= start && m <= end);
    const every = Math.ceil(inRange.length / MAX_TICKS) || 1;
    return inRange.filter((_, i) => i % every === 0).map(m => ((m - start) / span) * 100);
  }, [moments, start, end, span]);

  const toggle = () => {
    if (!playing && at === undefined) onChange(start);
    setPlaying(p => !p);
  };
  const live = at === undefined;
  const label = live ? 'Live' : clockTime(at);

  return <div className="flex h-10 shrink-0 items-center gap-2 border-t border-border px-2">
    <button type="button" className={`${smallButton} w-7`} aria-label={playing ? 'Pause replay' : 'Play replay'} title={playing ? 'Pause replay' : 'Play replay'} onClick={toggle}>
      {playing ? <Pause size={14} /> : <Play size={14} />}
    </button>
    <div className="relative h-5 min-w-0 flex-1">
      <svg className="pointer-events-none absolute inset-x-0 top-1/2 h-3 w-full -translate-y-1/2" preserveAspectRatio="none" viewBox="0 0 100 12" aria-hidden="true">
        {ticks.map((x, i) => <line key={i} x1={x} x2={x} y1="2" y2="10" stroke="var(--text-3)" strokeOpacity="0.45" strokeWidth="0.3" vectorEffect="non-scaling-stroke" />)}
      </svg>
      <input type="range" aria-label="Replay time" aria-valuetext={label}
        min={start} max={end} step={Math.max(1000, Math.round(span / 400))} value={at ?? end}
        onChange={e => { setPlaying(false); const v = Number(e.target.value); onChange(v >= end ? undefined : v); }}
        className="relative h-5 w-full cursor-pointer accent-[var(--accent-text)]" />
    </div>
    <span className="w-16 shrink-0 text-right text-[12px] tabular-nums text-text-3" aria-hidden="true">{live ? '' : label}</span>
    <button type="button" className={`${smallButton} px-2 text-[12px] ${live ? 'text-text-3' : ''}`} aria-label="Jump to live" disabled={live}
      onClick={() => { setPlaying(false); onChange(undefined); }}>Live</button>
  </div>;
}
