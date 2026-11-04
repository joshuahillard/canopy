/** Kept for callers outside this lane (automationsRoute, palette entries). The Inbox route lives in ../inbox/route. */
export { closeInbox as closeWorkItems, openWorkItem } from '../inbox/route';
export const openSettingsSection = (detail: 'inbox' | 'health') => window.dispatchEvent(new CustomEvent('canopy:open-settings', { detail }));
