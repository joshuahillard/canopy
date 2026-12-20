import { useEffect, useState } from 'react';
import { Segmented } from '../ui';
import { Button } from '../ui';
import { Hint, Row, Switch } from '../settings/ui';
import { askPermission, inQuietHours, permission, setNotify, showNotification, useNotify, type Permission } from './notify';
import { playTone } from '../sound';
import { setBudget, useBudget } from './budget';

const BLOCKED = 'The browser blocks notifications for this site. Allow them in the site settings (the icon left of the address), then turn this on again.';

/** Settings section: desktop notifications, sound and quiet hours. */
export function NotifySettings({ sound, onSound }: { sound: boolean; onSound: (on: boolean) => void }) {
  const p = useNotify();
  const [perm, setPerm] = useState<Permission>(permission);
  // The browser's site settings can change permission while this panel is open.
  useEffect(() => {
    const check = () => setPerm(permission());
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => { window.removeEventListener('focus', check); document.removeEventListener('visibilitychange', check); };
  }, []);
  const blocked = perm === 'denied' || perm === 'unsupported';
  const turnOn = async (on: boolean) => {
    if (!on) { setNotify({ desktop: false }); return; }
    const next = await askPermission();
    setPerm(next);
    setNotify({ desktop: next === 'granted' });
  };
  const quietNow = inQuietHours(p);
  const budget = useBudget();
  return <>
    <Row label="Desktop notifications" hint={perm === 'unsupported' ? 'This browser has no desktop notifications.' : perm === 'denied' ? BLOCKED : 'A system notification when a chat needs you or finishes.'}>
      <Switch on={p.desktop && perm === 'granted'} label="Desktop notifications" busy={perm === 'unsupported'} onChange={(on) => void turnOn(on)} />
    </Row>
    <fieldset disabled={!p.desktop || blocked} className="flex flex-col gap-0">
      <legend className="sr-only">Notify me when</legend>
      <Row label="A chat is waiting on you" hint="Permission prompts and questions."><Switch on={p.onWaiting} label="Notify when a chat is waiting" onChange={(v) => setNotify({ onWaiting: v })} /></Row>
      <Row label="A chat finishes its turn"><Switch on={p.onFinished} label="Notify when a chat finishes" onChange={(v) => setNotify({ onFinished: v })} /></Row>
      <Row label="A dispatched agent returns" hint="Can be busy during big runs."><Switch on={p.onAgent} label="Notify when an agent returns" onChange={(v) => setNotify({ onAgent: v })} /></Row>
      <Row label="Only when Canopy is in the background"><Switch on={p.onlyHidden} label="Only notify when Canopy is in the background" onChange={(v) => setNotify({ onlyHidden: v })} /></Row>
    </fieldset>
    <Row label="Daily budget warning" hint={budget ? `Warns at 80% and 100% of $${budget.toFixed(2)} a day, in Canopy and on the desktop when that is on.` : 'Set a daily budget to get a warning at 80% and 100% of it.'}>
      <span className="flex items-center gap-2">
        <label className="flex h-[var(--control-h-lg)] items-center gap-1 rounded-[var(--radius-s)] border border-border bg-[var(--raised)] px-2 text-[13px] text-text-2">$
          <input type="number" min="0" step="1" inputMode="decimal" aria-label="Daily budget in US dollars" placeholder="off" defaultValue={budget ?? ''}
            onChange={(e) => setBudget(e.target.value ? Number(e.target.value) : null)}
            className="w-14 bg-transparent text-text tabular-nums outline-none" />
          <span className="text-text-3">a day</span>
        </label>
        <Switch on={p.onBudget && !!budget} label="Daily budget warning" busy={!budget} onChange={(v) => setNotify({ onBudget: v })} />
      </span>
    </Row>
    <Row label="Fast-spending chat warning" hint={p.runawayUsd > 0 ? `Warns when one working chat spends more than $${p.runawayUsd} in 10 minutes.` : 'Off. Set a dollar amount to watch for a chat spending fast.'}>
      <label className="flex h-[var(--control-h-lg)] items-center gap-1 rounded-[var(--radius-s)] border border-border bg-[var(--raised)] px-2 text-[13px] text-text-2">$
        <input type="number" min="0" step="1" inputMode="decimal" aria-label="Dollars in 10 minutes before a chat counts as spending fast" placeholder="off" defaultValue={p.runawayUsd || ''}
          onBlur={(e) => setNotify({ runawayUsd: Math.max(0, Number(e.target.value) || 0) })}
          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          className="w-14 bg-transparent text-text tabular-nums outline-none" />
        <span className="text-text-3">per 10 min</span>
      </label>
    </Row>
    <Row label="Season failures" hint="A Mac notification once per error per day, sent by Canopy."><span className="text-[length:var(--fs-body)] text-text-2">Always on</span></Row>
    <Row label="Sound" hint="A soft tone when a chat waits or an agent returns.">
      <Segmented value={sound ? 'on' : 'off'} options={[{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }]} onChange={(v) => onSound(v === 'on')} />
    </Row>
    <Row label="Quiet hours" hint={p.quiet ? (quietNow ? 'Quiet now. No sounds or notifications until it ends.' : 'No sounds or notifications in this window.') : 'Silence sounds and notifications overnight.'}>
      <Switch on={p.quiet} label="Quiet hours" onChange={(v) => setNotify({ quiet: v })} />
    </Row>
    {p.quiet && <div className="st-row">
      <div className="text-[13px] text-text">From</div>
      <div className="flex items-center gap-2 text-[13px] text-text-2">
        <input type="time" aria-label="Quiet hours start" value={p.quietFrom} onChange={(e) => e.target.value && setNotify({ quietFrom: e.target.value })} className="aw-time" />
        to
        <input type="time" aria-label="Quiet hours end" value={p.quietTo} onChange={(e) => e.target.value && setNotify({ quietTo: e.target.value })} className="aw-time" />
      </div>
    </div>}
    <div className="flex flex-wrap items-center gap-2">
      <Button className="disabled:!opacity-40 disabled:!text-text-3" disabled={!p.desktop || perm !== 'granted'} onClick={() => showNotification('Canopy test', 'Notifications are working.')}>Send a test notification</Button>
      <Button disabled={!sound} onClick={() => playTone('waiting', true)}>Play the tone</Button>
    </div>
    {(!p.desktop || perm !== 'granted') && <Hint>Turn on desktop notifications to send a test.</Hint>}
    <Hint>These settings live in this browser.</Hint>
  </>;
}
