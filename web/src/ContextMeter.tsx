import { contextPercent } from './models';

const R = 13;
const C = 2 * Math.PI * R;
const k = (n: number) => n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);

/** A ring that fills as the chat uses up the model's context window. */
export function ContextMeter({ used, window }: { used: number; window: number }) {
  const pct = contextPercent(used, window);
  const text = `Context ${pct} percent used, ${k(used)} of ${k(window)} tokens`;
  return <svg role="img" aria-label={text} viewBox="0 0 32 32" className="size-[var(--icon-btn)] -rotate-90">
    <title>{text}</title>
    <circle cx="16" cy="16" r={R} fill="none" strokeWidth="3" style={{ stroke: 'var(--glass-edge)' }} />
    <circle cx="16" cy="16" r={R} fill="none" strokeWidth="3" strokeLinecap="round" strokeDasharray={C} strokeDashoffset={C * (1 - pct / 100)}
      style={{ stroke: pct >= 80 ? 'var(--waiting)' : 'var(--accent-text)' }} />
  </svg>;
}
