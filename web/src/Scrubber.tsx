import { useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react';
import { Radio } from 'lucide-react';
import { Button } from './ui';

type Props = {
  range: [number, number];
  t: number;
  live: boolean;
  onChange: (t: number) => void;
  onLive: () => void;
};

const MINUTE = 60_000;
const HOUR = 3_600_000;

const clock = (ms: number, seconds = false) =>
  new Date(ms).toLocaleTimeString([], {
    hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}), hour12: false,
  });

const STEPS = [10_000, 30_000, MINUTE, 5 * MINUTE, 10 * MINUTE, 15 * MINUTE, 30 * MINUTE, HOUR, 2 * HOUR, 3 * HOUR, 6 * HOUR];

/** Ticks on round local-time marks across the whole range, at most about nine. */
function ticksFor([a, b]: [number, number]) {
  const step = STEPS.find((x) => (b - a) / x <= 9) ?? STEPS[STEPS.length - 1];
  const off = new Date(a).getTimezoneOffset() * MINUTE;
  const ticks: number[] = [];
  for (let t = Math.ceil((a - off) / step) * step + off; t <= b; t += step) ticks.push(t);
  return { ticks, seconds: step < MINUTE };
}

export function Scrubber({ range, t, live, onChange, onLive }: Props) {
  const { ticks, seconds } = ticksFor(range);
  const track = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [a, b] = range;
  const span = Math.max(b - a, 1);
  const pct = (ms: number) => `${Math.min(100, Math.max(0, ((ms - a) / span) * 100))}%`;

  const fromPointer = (e: PointerEvent) => {
    const r = track.current!.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    onChange(a + f * span);
  };

  const onKey = (e: KeyboardEvent) => {
    const dir = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!dir) return;
    e.preventDefault();
    onChange(Math.min(b, Math.max(a, t + dir * MINUTE)));
  };

  const label: CSSProperties = { fontSize: 12, lineHeight: '16px', fontVariantNumeric: 'tabular-nums', color: 'var(--text-2)', whiteSpace: 'nowrap' };

  return (
    <div
      className="glass"
      style={{ height: 48, width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: '0 12px', boxSizing: 'border-box', borderRadius: 8 }}
    >
      <div
        ref={track}
        role="slider"
        tabIndex={0}
        aria-label="Time"
        aria-valuemin={a}
        aria-valuemax={b}
        aria-valuenow={Math.round(t)}
        aria-valuetext={clock(t, true)}
        onKeyDown={onKey}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDragging(true); fromPointer(e); }}
        onPointerMove={(e) => { if (dragging) fromPointer(e); }}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
        style={{ position: 'relative', flex: 1, height: 40, cursor: 'pointer', touchAction: 'none', outlineOffset: -2, margin: '0 16px' }}
      >
        <div style={{ position: 'absolute', left: 0, right: 0, top: 11, height: 2, borderRadius: 1, background: 'var(--border)' }} />
        <div style={{ position: 'absolute', left: 0, top: 11, height: 2, borderRadius: 1, width: pct(t), background: 'var(--accent-fill)' }} />
        {ticks.map((ms) => (
          <div key={ms} style={{ position: 'absolute', left: pct(ms), top: 16 }}>
            <div style={{ width: 1, height: 4, background: 'var(--text-3)' }} />
            <div style={{ ...label, color: 'var(--text-3)', transform: 'translateX(-50%)', marginTop: 2 }}>{clock(ms, seconds)}</div>
          </div>
        ))}
        <div
          style={{
            position: 'absolute', top: 6, left: pct(t), width: 4, height: 12, marginLeft: -2, borderRadius: 2,
            background: live ? 'var(--accent-text)' : 'var(--text)',
          }}
        />
      </div>
      {!live && <span style={label}>{clock(t, true)}</span>}
      <Button variant={live ? 'primary' : 'ghost'} icon={Radio} onClick={onLive} aria-pressed={live}>Live</Button>
    </div>
  );
}
