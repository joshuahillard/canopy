import type { Session } from '../shared';
import { COMMAND_EVENT } from '../useShortcuts';
import { formatKeys } from '../shortcuts';
import { markAllSeen } from './unread';
import { startTour } from './Tour';

export const PROMPTS_EVENT = 'canopy:prompts';
const command = (id: string) => () => window.dispatchEvent(new CustomEvent(COMMAND_EVENT, { detail: { id } }));

/** Open a settings section the same way a link would, so the app's router handles it. */
function openSettings(section: string) {
  const p = new URLSearchParams(location.search);
  p.set('view', 'settings');
  p.set('section', section);
  history.pushState(null, '', `?${p}`);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/** Palette entries for the quality-of-life features. */
export function qolCommands(sessions: Record<string, Session>) {
  const inChat = !!document.querySelector('section[aria-label="Chat"]');
  return [
    { id: 'qol-help', label: 'Keyboard shortcuts', keys: '?', run: command('app.help') },
    ...(inChat ? [{ id: 'qol-find', label: 'Find in this chat', keys: formatKeys('Mod+F'), run: command('session.find') }] : []),
    { id: 'qol-prompts', label: 'Manage saved prompts', run: () => window.dispatchEvent(new Event(PROMPTS_EVENT)) },
    { id: 'qol-notify', label: 'Notification and sound settings', run: () => openSettings('notifications') },
    { id: 'qol-read', label: 'Mark all chats as read', run: () => markAllSeen(Object.fromEntries(Object.values(sessions).map((s) => [s.key, Date.parse(s.last_seen) || Date.now()]))) },
    { id: 'qol-tour', label: 'Take the Canopy tour', run: startTour },
  ];
}
