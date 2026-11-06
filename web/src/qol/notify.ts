import { useSyncExternalStore } from 'react';
import type { State } from '../shared';

/** What Canopy announces, and when it keeps quiet. Stored per browser. */
export interface NotifyPrefs {
  desktop: boolean;
  onWaiting: boolean;
  onFinished: boolean;
  onAgent: boolean;
  onBudget: boolean;
  /** Warn when one chat spends more than this many dollars in ten minutes; 0 turns it off. */
  runawayUsd: number;
  onlyHidden: boolean;
  quiet: boolean;
  quietFrom: string;
  quietTo: string;
}

export const DEFAULT_NOTIFY: NotifyPrefs = {
  desktop: false, onWaiting: true, onFinished: true, onAgent: false, onBudget: true, runawayUsd: 5, onlyHidden: true, quiet: false, quietFrom: '22:00', quietTo: '07:00',
};

const KEY = 'canopy.notify';
const listeners = new Set<() => void>();
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

function read(): NotifyPrefs {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    const out = { ...DEFAULT_NOTIFY };
    for (const k of Object.keys(DEFAULT_NOTIFY) as (keyof NotifyPrefs)[]) {
      if (typeof p[k] === typeof DEFAULT_NOTIFY[k]) (out as Record<string, unknown>)[k] = p[k];
    }
    if (!HHMM.test(out.quietFrom)) out.quietFrom = DEFAULT_NOTIFY.quietFrom;
    if (!HHMM.test(out.quietTo)) out.quietTo = DEFAULT_NOTIFY.quietTo;
    return out;
  } catch { return { ...DEFAULT_NOTIFY }; }
}

let prefs: NotifyPrefs = typeof localStorage === 'undefined' ? { ...DEFAULT_NOTIFY } : read();

if (typeof window !== 'undefined') window.addEventListener('storage', (e) => {
  if (e.key !== KEY) return;
  prefs = read();
  for (const l of listeners) l();
});

export const getNotify = () => prefs;
export const useNotify = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => prefs);
export function setNotify(patch: Partial<NotifyPrefs>) {
  prefs = { ...prefs, ...patch };
  localStorage.setItem(KEY, JSON.stringify(prefs));
  for (const l of listeners) l();
}

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** True inside quiet hours. A window like 22:00 to 07:00 wraps past midnight. */
export function inQuietHours(p: NotifyPrefs = prefs, at = new Date()): boolean {
  if (!p.quiet) return false;
  const now = at.getHours() * 60 + at.getMinutes();
  const from = minutes(p.quietFrom);
  const to = minutes(p.quietTo);
  if (from === to) return true;
  return from < to ? now >= from && now < to : now >= from || now < to;
}

export type Permission = NotificationPermission | 'unsupported';
export const permission = (): Permission => (typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);

export async function askPermission(): Promise<Permission> {
  if (typeof Notification === 'undefined') return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  return Notification.requestPermission();
}

/** Show one desktop notification; clicking it brings Canopy forward on that chat. */
export function showNotification(title: string, body: string, chatKey?: string) {
  if (permission() !== 'granted') return null;
  const n = new Notification(title, { body, tag: chatKey ? `canopy:${chatKey}` : undefined, silent: true });
  n.onclick = () => {
    window.focus();
    if (chatKey) window.dispatchEvent(new CustomEvent('canopy:open-chat', { detail: chatKey }));
    n.close();
  };
  return n;
}

export type Kind = 'waiting' | 'finished' | 'agent';
export interface Change { key: string; kind: Kind; detail: string }


export type Snap = Map<string, { status: string; subs: Map<string, string> }>;

export function snapshot(state: State): Snap {
  const out: Snap = new Map();
  for (const s of Object.values(state.sessions)) {
    out.set(s.key, { status: String(s.status), subs: new Map(Object.values(s.subagents ?? {}).map((a) => [a.agent_id, String(a.status)])) });
  }
  return out;
}

/** Status moves that deserve a heads-up: a chat starts waiting, a turn ends, a subagent returns.
 *  Headless and empty runs are not chats, and skip names the chats archived or deleted in this browser. */
export function changes(before: Snap, state: State, skip: (key: string) => boolean = () => false): Change[] {
  const out: Change[] = [];
  for (const s of Object.values(state.sessions)) {
    const was = before.get(s.key);
    const flags = s as { headless?: boolean; empty?: boolean };
    if (!was || flags.headless || flags.empty || skip(s.key)) continue;
    if (s.status === 'waiting' && was.status !== 'waiting') out.push({ key: s.key, kind: 'waiting', detail: s.waiting_reason ?? '' });
    else if (s.status === 'idle' && was.status === 'working') out.push({ key: s.key, kind: 'finished', detail: '' });
    for (const a of Object.values(s.subagents ?? {})) {
      const prev = was.subs.get(a.agent_id);
      if (a.status === 'done' && prev && prev !== 'done') out.push({ key: s.key, kind: 'agent', detail: a.description ?? a.agent_type ?? '' });
      // A subagent can wait on Josh while its parent still reads as working.
      else if (a.status === 'waiting' && prev && prev !== 'waiting' && s.status !== 'waiting') out.push({ key: s.key, kind: 'waiting', detail: `${a.agent_type ?? 'An agent'} needs you` });
    }
  }
  return out;
}

