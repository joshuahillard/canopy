export type Kind = 'skip' | 'chat' | 'link' | 'message' | 'selection' | 'page';

export interface Probe {
  closest: (selector: string) => unknown;
  selection: string;
}

/** Decide which menu a right click gets. Inputs keep the browser menu. */
export function classify(t: Probe): Kind {
  if (t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return 'skip';
  if (t.closest('[role="tab"], [data-chat]')) return 'chat';
  if (t.closest('a[href]')) return 'link';
  if (t.selection.trim()) return 'selection';
  if (t.closest('[data-message-id]')) return 'message';
  return 'page';
}

/** Chat key from a data-chat value or a tab id (aw-tab-<encoded key>). */
export function chatKeyOf(el: { id?: string; dataset?: Record<string, string | undefined> }): string | null {
  const d = el.dataset?.chat;
  if (d) return d;
  const id = el.id ?? '';
  return id.startsWith('aw-tab-') ? decodeURIComponent(id.slice(7)) : null;
}

/** Place a w x h menu at the pointer, kept inside the viewport. */
export function place(x: number, y: number, w: number, h: number, vw: number, vh: number, pad = 8) {
  return {
    left: Math.max(pad, Math.min(x, vw - w - pad)),
    top: Math.max(pad, Math.min(y, vh - h - pad)),
  };
}

/** A keydown that useShortcuts reads as `keys` ("Mod+Shift+K"), or null when the action has no keys. */
export function keyInit(keys: string, mac: boolean): KeyboardEventInit | null {
  if (!keys) return null;
  const mods = keys.split(/\+(?!$)/);
  const key = mods.pop()!;
  const has = (m: string) => mods.includes(m);
  return {
    key: key.length === 1 ? key.toLowerCase() : key,
    code: /^[A-Z]$/.test(key) ? `Key${key}` : /^\d$/.test(key) ? `Digit${key}` : '',
    ctrlKey: mac ? has('Ctrl') : has('Mod'), metaKey: mac && has('Mod'), altKey: has('Alt'), shiftKey: has('Shift'),
    bubbles: true, cancelable: true,
  };
}
