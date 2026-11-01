import { useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, PointerEvent } from 'react';

type Props = {
  range: [number, number];
  t: number;
  live: boolean;
  onChange: (t: number) => void;
  onLive: () => void;
};

const MINUTE = 60_000;
const HOUR = 3_600_000;
const MONO = 'var(--font-mono, "JetBrains Mono Variable", ui-monospace, monospace)';
const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';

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

  const mono: CSSProperties = { fontFamily: MONO, fontSize: 12.5 };

  return (
    <div style={{ height: 56, width: '100%', display: 'flex', alignItems: 'center', gap: 20, padding: '0 24px', boxSizing: 'border-box' }}>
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
        style={{ position: 'relative', flex: 1, height: 56, cursor: 'pointer', touchAction: 'none', outlineOffset: -2 }}
      >
        <div style={{ position: 'absolute', left: 0, right: 0, top: 22, height: 1, background: 'var(--hairline, #1e1e23)' }} />
        {ticks.map((ms) => (
          <div key={ms} style={{ position: 'absolute', left: pct(ms), top: 22 }}>
            <div style={{ width: 1, height: 8, background: 'var(--dim, #9a9aa3)' }} />
            <div style={{ ...mono, fontSize: 12, color: 'var(--dim, #9a9aa3)', transform: 'translateX(-50%)', marginTop: 4, whiteSpace: 'nowrap' }}>
              {clock(ms, seconds)}
            </div>
          </div>
        ))}
        <div
          style={{
            position: 'absolute', top: 10, left: pct(t), width: 3, height: 26, marginLeft: -1, borderRadius: 1,
            background: live ? 'var(--accent, #5b8def)' : 'var(--text, #ededf0)',
            transition: dragging ? 'none' : `left 180ms ${EASE}`,
          }}
        />
      </div>
      {!live && <span style={{ ...mono, color: 'var(--dim, #9a9aa3)' }}>{clock(t, true)}</span>}
      <button
        type="button"
        onClick={onLive}
        aria-pressed={live}
        style={{
          font: 'inherit', fontSize: 14, background: 'none', border: 0, padding: '8px 0', cursor: 'pointer',
          color: live ? 'var(--accent, #5b8def)' : 'var(--dim, #9a9aa3)',
        }}
      >
        Live
      </button>
    </div>
  );
}
