import { contextPercent } from './models';

const R = 13;
const C = 2 * Math.PI * R;
const k = (n: number) => n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);

/** A ring and a percent that fill as the chat uses up the model's context window. */
export function ContextMeter({ used, window }: { used: number; window: number }) {
  const pct = contextPercent(used, window);
  const text = `Context ${pct} percent used, ${k(used)} of ${k(window)} tokens`;
  return <span role="img" aria-label={text} title={text} className="inline-flex shrink-0 items-center gap-1.5 text-[length:var(--fs-meta)] tabular-nums text-text">
    <svg aria-hidden viewBox="0 0 32 32" className="size-5 -rotate-90">
      <circle cx="16" cy="16" r={R} fill="none" strokeWidth="3" style={{ stroke: 'var(--glass-edge)' }} />
      <circle cx="16" cy="16" r={R} fill="none" strokeWidth="3" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - pct / 100)}
        style={{ stroke: pct >= 80 ? 'var(--waiting)' : 'var(--accent-text)' }} />
    </svg>
    <span aria-hidden>{pct}%</span>
  </span>;
}
