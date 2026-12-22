export type ActionId =
  | 'app.settings' | 'app.palette' | 'app.home' | 'app.toggleCanopy' | 'app.terminal' | 'app.help'
  | 'nav.next' | 'nav.prev'
  | 'session.new' | 'session.send' | 'session.stop' | 'session.focusComposer' | 'session.jumpLatest' | 'session.find' | 'session.prevTurn' | 'session.nextTurn'
  // board lane
  | 'board.addCard' | 'board.undo';

export interface Binding {
  id: ActionId;
  label: string;
  group: 'App' | 'Navigate' | 'Session';
  keys: string;
  browserEats?: true;
  /** Only claim the keys while this selector is on the page, so the browser keeps them elsewhere. */
  scope?: string;
  /** Leave the keys to text boxes, where they move the cursor. */
  notInText?: true;
}

export type Overrides = Partial<Record<ActionId, string>>;

export const DEFAULT_BINDINGS: Binding[] = [
  { id: 'app.settings', label: 'Settings', group: 'App', keys: 'Mod+,' },
  { id: 'app.palette', label: 'Command palette', group: 'App', keys: 'Mod+K' },
  { id: 'app.home', label: 'Dashboard', group: 'App', keys: 'Mod+Shift+H' },
  { id: 'app.toggleCanopy', label: 'Toggle Canopy panel', group: 'App', keys: 'Mod+Alt+B' },
  { id: 'app.terminal', label: 'Toggle terminal', group: 'App', keys: 'Mod+Alt+T' },
  { id: 'app.help', label: 'Keyboard shortcuts', group: 'App', keys: 'Shift+/' },
  { id: 'nav.next', label: 'Next chat in the list', group: 'Navigate', keys: 'J' },
  { id: 'nav.prev', label: 'Previous chat in the list', group: 'Navigate', keys: 'K' },
  { id: 'session.new', label: 'New chat', group: 'Session', keys: 'Mod+N', browserEats: true },
  { id: 'session.send', label: 'Send', group: 'Session', keys: 'Mod+Enter' },
  { id: 'session.stop', label: 'Stop', group: 'Session', keys: 'Escape' },
  { id: 'session.focusComposer', label: 'Focus composer', group: 'Session', keys: '/' },
  { id: 'session.jumpLatest', label: 'Jump to latest', group: 'Session', keys: 'Mod+End', notInText: true },
  { id: 'session.find', label: 'Find in this chat', group: 'Session', keys: 'Mod+F', scope: 'section[aria-label="Chat"]' },
  { id: 'session.prevTurn', label: 'Previous message of yours', group: 'Session', keys: 'Alt+ArrowUp', scope: 'section[aria-label="Chat"]', notInText: true },
  { id: 'session.nextTurn', label: 'Next message of yours', group: 'Session', keys: 'Alt+ArrowDown', scope: 'section[aria-label="Chat"]', notInText: true },
  // board lane
  { id: 'board.addCard', label: 'Add a card on the board', group: 'Navigate', keys: 'C', scope: '.bd-page', notInText: true },
  { id: 'board.undo', label: 'Undo the last board archive or delete', group: 'Navigate', keys: 'Mod+Z', scope: '.bd-page', notInText: true },
];

export function resolveBindings(o: Overrides): Record<ActionId, string> {
  const out = {} as Record<ActionId, string>;
  for (const b of DEFAULT_BINDINGS) out[b.id] = o[b.id] ?? b.keys;
  return out;
}

const CODE_KEYS: Record<string, string> = {
  BracketLeft: '[', BracketRight: ']', Backslash: '\\', Comma: ',', Period: '.',
  Minus: '-', Equal: '=', Backquote: '`', Slash: '/', Semicolon: ';', Quote: "'",
  NumpadAdd: '=', NumpadSubtract: '-',
};

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** True while an input method is still composing: WebKit on macOS sends the confirming Enter with keyCode 229 after composition ends. */
export const composing = (e: Pick<KeyboardEvent, 'isComposing' | 'keyCode'>) => e.isComposing || e.keyCode === 229;

/** On macOS only Cmd is Mod; Ctrl stays its own key, so Ctrl+K and Ctrl+N keep editing text. */
export function eventToKeys(e: KeyboardEvent, mac = IS_MAC): string | null {
  if (['Control', 'Meta', 'Alt', 'Shift', 'AltGraph'].includes(e.key)) return null;
  let key: string;
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
  else key = CODE_KEYS[e.code] ?? (e.key.length === 1 ? e.key.toUpperCase() : e.key);
  const parts: string[] = [];
  if (mac ? e.metaKey : e.ctrlKey || e.metaKey) parts.push('Mod');
  if (mac && e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(key);
  return parts.join('+');
}

/** Chords with a modifier (Cmd, macOS Ctrl, Alt) and Escape still run while a text box has focus; plain keys type. */
export const worksInTextBox = (keys: string) => keys === 'Escape' || /^(Mod|Ctrl|Alt)[+]/.test(keys);

const MAC_GLYPHS: Record<string, string> = {
  Mod: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧',
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓',
  Escape: 'Esc', Enter: '↩',
};
const WIN_NAMES: Record<string, string> = {
  Mod: 'Ctrl', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc',
};

export function formatKeys(keys: string): string {
  if (!keys) return 'Unbound';
  if (keys === 'Shift+/') return '?';
  const names = IS_MAC ? MAC_GLYPHS : WIN_NAMES;
  const parts = keys.split(/\+(?!$)/).map((p) => names[p] ?? p);
  return IS_MAC ? parts.join('') : parts.join('+');
}

export const BROWSER_TAB_NOTE =
  'Chords marked as browser shortcuts only reach Canopy when it runs as an app window, because a normal browser tab handles them first.';
