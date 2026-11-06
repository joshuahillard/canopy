import { useEffect, useRef, useState } from 'react';
import { Wallet, X } from 'lucide-react';
import { firedToday, markFired, nextWarning, readBudget, today } from './budget';
import { runaway, type Samples } from './runaway';
import type { State } from '../shared';
import { sessionCost } from '../numbers';
import { cleanTitle } from '../sessions';
import { getNotify, inQuietHours, permission, showNotification, useNotify, type NotifyPrefs } from './notify';
import { useServerStatus } from '../useLive';

const EVERY_MS = 60_000;
const money = (n: number) => `$${n.toFixed(2)}`;
const away = (p: NotifyPrefs) => !p.onlyHidden || document.hidden || !document.hasFocus();

/** Watches today's estimated cost against the daily budget and warns once at 80% and once at 100%. */
export function BudgetWatch({ state }: { state: State }) {
  const prefs = useNotify();
  const [warning, setWarning] = useState<{ text: string; day: string } | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const samples = useRef<Samples>(new Map());
  // A hidden or dropped stream freezes state, so its costs are stale. Sample only live data, and start over when the stream changes.
  const status = useServerStatus();
  const fresh = useRef(true);
  fresh.current = status === 'live' || status === 'polling';
  useEffect(() => { samples.current.clear(); }, [status]);
  const warned = useRef(new Map<string, number>());
  // Runaway check: once a minute, any working chat that spent more than the limit in ten minutes gets one warning per ten minutes.
  useEffect(() => {
    if (!(prefs.runawayUsd > 0)) return;
    const tick = () => {
      if (!fresh.current) return;
      const now = Date.now();
      // A worker can spend while its parent reads idle or waiting, so a running subagent counts too.
      const working = Object.values(stateRef.current.sessions).filter((s) => s.status === 'working' || Object.values(s.subagents ?? {}).some((a) => a.status === 'working'));
      const hits = runaway(samples.current, Object.fromEntries(working.map((s) => [s.key, sessionCost(s)])), now, getNotify().runawayUsd);
      for (const [k, at] of warned.current) if (now - at > 10 * 60_000) warned.current.delete(k);
      for (const h of hits) {
        if (now - (warned.current.get(h.key) ?? 0) < 10 * 60_000) continue;
        warned.current.set(h.key, now);
        const s = stateRef.current.sessions[h.key];
        const text = `${cleanTitle(s?.ask ?? '') || 'A chat'} spent about ${money(h.spent)} in the last 10 minutes.`;
        setWarning({ text, day: today() });
        const p = getNotify();
        if (p.desktop && permission() === 'granted' && !inQuietHours(p) && away(p)) showNotification('Chat spending fast', text, h.key);
      }
    };
    tick();
    const id = setInterval(tick, 60_000);
    return () => clearInterval(id);
  }, [prefs.runawayUsd]);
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
        const t = nextWarning(cost, budget, firedToday(budget));
        if (t === null) return;
        // In quiet hours with Canopy out of sight, wait: marking it now would mean nobody ever sees it.
        if (inQuietHours(getNotify()) && document.hidden) return;
        markFired(t, budget);
        const text = t >= 1
          ? `Today's estimated cost is ${money(cost)}, over your ${money(budget)} daily budget.`
          : `Today's estimated cost is ${money(cost)}, ${Math.round(t * 100)}% of your ${money(budget)} daily budget.`;
        setWarning({ text, day: today() });
        const p = getNotify();
        if (p.desktop && permission() === 'granted' && !inQuietHours(p) && away(p)) showNotification(t >= 1 ? 'Daily budget reached' : 'Daily budget at 80%', text);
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
