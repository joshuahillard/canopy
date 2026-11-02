import { useEffect, useState } from 'react';
import { Wallet, X } from 'lucide-react';
import { firedToday, markFired, nextWarning, readBudget, today } from './budget';
import { getNotify, inQuietHours, permission, showNotification, useNotify } from './notify';

const EVERY_MS = 60_000;
const money = (n: number) => `$${n.toFixed(2)}`;

/** Watches today's estimated cost against the daily budget and warns once at 80% and once at 100%. */
export function BudgetWatch() {
  const prefs = useNotify();
  const [warning, setWarning] = useState<{ text: string; day: string } | null>(null);
  useEffect(() => {
    if (!prefs.onBudget) return;
    let dead = false;
    const check = async () => {
      // A new day resets spending, so yesterday's warning goes away.
      setWarning((w) => (w && w.day !== today() ? null : w));
      const budget = readBudget();
      if (!budget || (document.hidden && !getNotify().desktop)) return;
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
        setWarning({ text, day: today() });
        const p = getNotify();
        if (p.desktop && permission() === 'granted' && !inQuietHours(p)) showNotification(t >= 1 ? 'Daily budget reached' : 'Daily budget at 80%', text);
      } catch { /* the reconnect banner covers a down server */ }
    };
    void check();
    const id = setInterval(() => void check(), EVERY_MS);
    return () => { dead = true; clearInterval(id); };
  }, [prefs.onBudget]);
  if (!warning) return null;
  return <div role="status" className="aw-reconnect aw-budget">
    <Wallet size={14} aria-hidden className="shrink-0 text-[var(--waiting)]" />
    <span>{warning.text}</span>
    <button type="button" className="aw-reconnect-btn" aria-label="Dismiss budget warning" onClick={() => setWarning(null)}><X size={13} aria-hidden /></button>
  </div>;
}
