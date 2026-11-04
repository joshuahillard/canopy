import { meterWindows, percentText, shownPercent } from './accountUsage';
import { untilReset } from '../../statusbar/UsageMeter';
import type { Limits } from '../../statusbar/UsageMeter';

type Win = NonNullable<Limits['weekly']>;

function UsageMeter({ name, w, showRemaining }: { name: string; w: Win; showRemaining: boolean }) {
  const pct = shownPercent(w, showRemaining);
  const reset = untilReset(w.resetsAt, Date.now());
  return (
    <div className="pv-meter whitespace-nowrap" style={{ width: '12.5rem' }} role="meter" aria-label={`${name} limit`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={`${percentText(w, showRemaining)}${reset ? `, resets in ${reset}` : ''}`}>
      <div className="flex justify-between gap-[var(--space-r-4)]"><span>{name}{reset && ` · ${reset}`}</span><span>{percentText(w, showRemaining)}</span></div>
      <div className="pv-bar"><span style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

export function ProviderAccountUsage({ limits, showRemaining }: { limits: Limits | null; showRemaining: boolean }) {
  return <>{meterWindows(limits).map((m) => <UsageMeter key={m.name} name={m.name} w={m.w} showRemaining={showRemaining} />)}</>;
}
