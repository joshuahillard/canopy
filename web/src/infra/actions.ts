import type { ActionKey, ActionResult, Card, CardExtra } from './types';
import { fixPrompt, isSnoozed, srcOf } from './model';

export interface CardAction { key: ActionKey | 'log' | 'reveal' | 'copy' | 'fix' | 'vercel'; label: string; confirm: 'inline' | 'dialog' | null; mutating: boolean }

const A = (key: CardAction['key'], label: string, confirm: CardAction['confirm'] = null, mutating = false): CardAction => ({ key, label, confirm, mutating });
const FIX = A('fix', 'Fix with agent');

export function actionsFor(c: Card): CardAction[] {
  const attention = c.red || c.status === 'late' || c.status === 'failed';
  const snoozed = isSnoozed(c);
  const src = srcOf(c);
  const snooze = snoozed ? [A('unsnooze', 'Unsnooze', null, true)] : attention ? [A('snooze', 'Snooze', 'inline', true)] : [];
  if (c.kind === 'job' && c.source === 'launchd') {
    return [
      A('run', 'Run now', 'inline', true),
      c.paused ? A('resume', 'Resume', 'dialog', true) : A('pause', 'Pause', 'dialog', true),
      A('log', 'Open log'), A('reveal', 'Reveal plist'), ...(c.fix ? [A('copy', 'Copy command')] : []), FIX, ...snooze,
    ];
  }
  // Windows Task Scheduler jobs are read only here: no run, pause or log actions yet.
  if (c.kind === 'job') return [FIX, ...snooze];
  if (src === 'vercel') return [A('vercel', 'Open in Vercel'), FIX];
  if (c.kind === 'lake') return [A('refresh', 'Refresh', 'dialog', true), FIX];
  return [FIX];
}

export function quickAction(c: Card): CardAction | null {
  if (c.red || c.status === 'failed') return FIX;
  return c.kind === 'job' && c.source === 'launchd' ? A('run', 'Run now', 'inline', true) : null;
}

export async function postAction(id: string, action: ActionKey, hours?: number): Promise<ActionResult> {
  try {
    const r = await fetch('api/infra/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, action, hours }) });
    const j = (await r.json().catch(() => null)) as Partial<ActionResult> | null;
    if (j && typeof j.ok === 'boolean') {
      if (j.ok) void import('../api').then((m) => m.sharedPollStore('/api/infra', 60_000).refresh(), () => {}); // every card and badge sees the new state at once
      return { ...j, ok: j.ok, action };
    }
    return { ok: false, action, error: `HTTP ${r.status}` };
  } catch (e) {
    return { ok: false, action, error: e instanceof Error ? e.message : String(e) };
  }
}

export function startFixChat(c: Card, extra: CardExtra | null): void {
  window.dispatchEvent(new CustomEvent('canopy:new-chat', { detail: { prompt: fixPrompt(c, extra) } }));
}
