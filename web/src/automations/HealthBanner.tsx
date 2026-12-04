import { ListX } from 'lucide-react';
import { Button } from '../ui';
import type { FailureStreak } from './model';

const sinceText = (at: string) =>
  new Date(at).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

export function HealthBanner({ streak, onOpenRuns }: { streak: FailureStreak; onOpenRuns: () => void }) {
  return (
    <div role="alert" className="cg-glass flex shrink-0 items-center gap-[var(--space-r-4)] rounded-[var(--r-card)] border px-[var(--space-r-5)] py-[var(--space-r-4)]"
      style={{ borderColor: 'color-mix(in srgb, var(--stale) 45%, var(--border))' }}>
      <div className="flex min-w-0 flex-1 flex-col gap-[var(--space-2)]">
        <div className="flex items-baseline gap-[var(--space-r-3)]">
          <span className="text-[length:var(--fs-page)] leading-none" style={{ color: 'var(--stale)' }}>{streak.count}</span>
          <div className="flex flex-col">
            <span className="text-[length:var(--fs-title)] text-text">failed automation runs in a row</span>
            <span className="text-[length:var(--fs-meta)] text-text-2">since {sinceText(streak.since)}</span>
          </div>
        </div>
        {streak.error && (
          <span title={streak.error} className="max-w-full self-start truncate rounded-[var(--r-chip)] bg-[var(--hover)] px-[var(--space-2)] font-mono text-[length:var(--fs-meta)] text-text">{streak.error}</span>
        )}
      </div>
      <Button variant="primary" icon={ListX} onClick={onOpenRuns} className="shrink-0">Open failed runs</Button>
    </div>
  );
}
