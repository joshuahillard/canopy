import { untilReset, type Limits } from '../statusbar/UsageMeter';
import { meterWindows, percentText, shownPercent } from './accountUsage';

export function ProviderAccountUsage({ limits, showRemaining }: { limits?: Limits | null; showRemaining: boolean }) {
  const wins = meterWindows(limits ?? null);
  if (!wins.length) {
    return <p className="pv-sub" style={{ marginTop: 0 }}>{limits?.auth === 'API key' ? 'This account uses an API key, so there are no plan limits.' : 'Usage is not available.'}</p>;
  }
  return (
    <div className="flex flex-wrap gap-3">
      {wins.map(({ name, w }) => {
        const reset = untilReset(w.resetsAt, Date.now());
        const text = percentText(w, showRemaining);
        const pct = shownPercent(w, showRemaining);
        return (
          <div key={name} className="pv-meter" style={{ width: '12.5rem', whiteSpace: 'nowrap' }} role="meter" aria-label={`${name} limit`}
            aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-valuetext={reset ? `${text}, resets in ${reset}` : text}>
            <div className="flex justify-between gap-2"><span>{name}{reset && ` · ${reset}`}</span><span>{text}</span></div>
            <div className="pv-bar"><span style={{ width: `${pct}%` }} /></div>
          </div>
        );
      })}
    </div>
  );
}
