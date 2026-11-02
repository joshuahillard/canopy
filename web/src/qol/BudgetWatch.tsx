import { useEffect, useState } from 'react';
import { Wallet, X } from 'lucide-react';
import { firedToday, markFired, nextWarning, useBudget } from './budget';
import { getNotify, inQuietHours, permission, showNotification, useNotify } from './notify';

const EVERY_MS = 60_000;
const money = (n: number) => `$${n.toFixed(2)}`;

/** Watches today's estimated cost against the daily budget and warns once at 80% and once at 100%. */
export function BudgetWatch() {
  const budget = useBudget();
  const prefs = useNotify();
  const [warning, setWarning] = useState<string | null>(null);
  useEffect(() => {
    if (!budget || !prefs.onBudget) return;
    let dead = false;
    const check = async () => {
      if (document.hidden && !getNotify().desktop) return;
      try {
        const res = await fetch('/api/metrics', { cache: 'no-store' });
        const cost = Number((await res.json()).costToday);
        if (dead || !Number.isFinite(cost)) return;
        const t = nextWarning(cost, budget, firedToday());
        if (t === null) return;
        markFired(t);
        const text = t >= 1
          ? `Today's estimated cost is ${money(cost)}, over your ${money(budget)} daily budget.`
          : `Today's estimated cost is ${money(cost)}, ${Math.round(t * 100)}% of your ${money(budget)} daily budget.`;
        setWarning(text);
        const p = getNotify();
        if (p.desktop && permission() === 'granted' && !inQuietHours(p)) showNotification(t >= 1 ? 'Daily budget reached' : 'Daily budget at 80%', text);
      } catch { /* the reconnect banner covers a down server */ }
    };
    void check();
    const id = setInterval(() => void check(), EVERY_MS);
    return () => { dead = true; clearInterval(id); };
  }, [budget, prefs.onBudget]);
  if (!warning) return null;
  return <div role="status" className="aw-reconnect aw-budget">
    <Wallet size={14} aria-hidden className="shrink-0 text-[var(--waiting)]" />
    <span>{warning}</span>
    <button type="button" className="aw-reconnect-btn" aria-label="Dismiss budget warning" onClick={() => setWarning(null)}><X size={13} aria-hidden /></button>
  </div>;
}
