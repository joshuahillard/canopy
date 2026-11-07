import { meterWindows, percentText, shownPercent } from './accountUsage';
import { untilReset } from '../../statusbar/UsageMeter';
import type { Limits } from '../../statusbar/UsageMeter';

type Win = NonNullable<Limits['weekly']>;

function UsageMeter({ name, w, showRemaining }: { name: string; w: Win; showRemaining: boolean }) {
  const pct = shownPercent(w, showRemaining);
  const reset = untilReset(w.resetsAt, Date.now());
  return (
    <div className="pv-meter w-[12.5rem] whitespace-nowrap" role="meter" aria-label={`${name} limit`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={`${percentText(w, showRemaining)}${reset ? `, resets in ${reset}` : ''}`}>
      <div className="flex justify-between gap-[var(--space-r-4)]"><span>{name}{reset && ` · ${reset}`}</span><span>{percentText(w, showRemaining)}</span></div>
      <div className="pv-bar"><span style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

export function ProviderAccountUsage({ limits, showRemaining }: { limits?: Limits | null; showRemaining: boolean }) {
  const wins = meterWindows(limits ?? null);
  if (!wins.length) return <span className="pv-sub !mt-0">{limits?.auth === 'API key' ? 'API key: no plan limits' : 'Usage unavailable'}</span>;
  return (
    <div className="flex flex-wrap items-center gap-[var(--space-r-4)]">
      {wins.map((m) => <UsageMeter key={m.name} name={m.name} w={m.w} showRemaining={showRemaining} />)}
    </div>
  );
}
