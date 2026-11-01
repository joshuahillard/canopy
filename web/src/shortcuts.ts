export type ActionId =
  | 'app.settings' | 'app.palette' | 'app.toggleSidebar' | 'app.toggleRightPanel'
  | 'session.new' | 'session.send' | 'session.stop' | 'session.focusComposer' | 'session.jumpLatest'
  | 'tab.close' | 'tab.closeOthers' | 'tab.closeAll' | 'tab.next' | 'tab.prev' | 'tab.cycleNext' | 'tab.cyclePrev'
  | 'tab.home' | 'tab.activate1' | 'tab.activate2' | 'tab.activate3' | 'tab.activate4' | 'tab.activate5' | 'tab.activate6' | 'tab.activate7' | 'tab.activate8' | 'tab.activateLast'
  | 'pane.splitRight' | 'pane.close' | 'pane.focusLeft' | 'pane.focusRight'
  | 'view.zoomIn' | 'view.zoomOut' | 'view.zoomReset';

export interface Binding {
  id: ActionId;
  label: string;
  group: 'App' | 'Tab' | 'Pane' | 'Session' | 'View';
  keys: string;
  browserEats?: true;
}

export type Overrides = Partial<Record<ActionId, string>>;

const activate = (n: number): Binding => ({
  id: `tab.activate${n}` as ActionId,
  label: `Activate ${n}`,
  group: 'Tab',
  keys: `Mod+${n}`,
  browserEats: true,
});

export const DEFAULT_BINDINGS: Binding[] = [
  { id: 'app.settings', label: 'Settings', group: 'App', keys: 'Mod+,' },
  { id: 'app.palette', label: 'Command Palette', group: 'App', keys: 'Mod+K' },
  { id: 'app.toggleSidebar', label: 'Toggle Sidebar', group: 'App', keys: 'Mod+B' },
  { id: 'app.toggleRightPanel', label: 'Toggle Right Panel', group: 'App', keys: 'Mod+Alt+B' },
  { id: 'session.new', label: 'New Session', group: 'Session', keys: 'Mod+T', browserEats: true },
  { id: 'session.send', label: 'Send Message', group: 'Session', keys: 'Mod+Enter' },
  { id: 'session.stop', label: 'Stop', group: 'Session', keys: 'Escape' },
  { id: 'session.focusComposer', label: 'Focus Composer', group: 'Session', keys: '/' },
  { id: 'session.jumpLatest', label: 'Jump to Latest', group: 'Session', keys: 'Mod+End' },
  { id: 'tab.close', label: 'Close', group: 'Tab', keys: 'Mod+W', browserEats: true },
  { id: 'tab.closeOthers', label: 'Close Others', group: 'Tab', keys: 'Mod+Alt+T' },
  { id: 'tab.closeAll', label: 'Close All', group: 'Tab', keys: 'Mod+Shift+W', browserEats: true },
  { id: 'tab.next', label: 'Next', group: 'Tab', keys: 'Mod+Shift+]' },
  { id: 'tab.prev', label: 'Previous', group: 'Tab', keys: 'Mod+Shift+[' },
  { id: 'tab.cycleNext', label: 'Cycle Next', group: 'Tab', keys: 'Mod+Tab', browserEats: true },
  { id: 'tab.cyclePrev', label: 'Cycle Previous', group: 'Tab', keys: 'Mod+Shift+Tab', browserEats: true },
  { id: 'tab.home', label: 'Home', group: 'Tab', keys: 'Mod+Shift+H' },
  ...[1, 2, 3, 4, 5, 6, 7, 8].map(activate),
  { id: 'tab.activateLast', label: 'Activate Last', group: 'Tab', keys: 'Mod+9', browserEats: true },
  { id: 'pane.splitRight', label: 'Split Right', group: 'Pane', keys: 'Mod+\\' },
  { id: 'pane.close', label: 'Close', group: 'Pane', keys: 'Mod+Shift+\\' },
  { id: 'pane.focusLeft', label: 'Focus Left', group: 'Pane', keys: 'Mod+Alt+ArrowLeft' },
  { id: 'pane.focusRight', label: 'Focus Right', group: 'Pane', keys: 'Mod+Alt+ArrowRight' },
  { id: 'view.zoomIn', label: 'Zoom In', group: 'View', keys: 'Mod+=' },
  { id: 'view.zoomOut', label: 'Zoom Out', group: 'View', keys: 'Mod+-' },
  { id: 'view.zoomReset', label: 'Reset Zoom', group: 'View', keys: 'Mod+0' },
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

export function eventToKeys(e: KeyboardEvent): string | null {
  if (['Control', 'Meta', 'Alt', 'Shift', 'AltGraph'].includes(e.key)) return null;
  let key: string;
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
  else key = CODE_KEYS[e.code] ?? (e.key.length === 1 ? e.key.toUpperCase() : e.key);
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Mod');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(key);
  return parts.join('+');
}

const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

const MAC_GLYPHS: Record<string, string> = {
  Mod: '⌘', Alt: '⌥', Shift: '⇧',
  ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓',
  Escape: 'Esc', Enter: '↩',
};
const WIN_NAMES: Record<string, string> = {
  Mod: 'Ctrl', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Escape: 'Esc',
};

export function formatKeys(keys: string): string {
  if (!keys) return 'Unbound';
  const names = IS_MAC ? MAC_GLYPHS : WIN_NAMES;
  const parts = keys.split(/\+(?!$)/).map((p) => names[p] ?? p);
  return IS_MAC ? parts.join('') : parts.join('+');
}

export const BROWSER_TAB_NOTE =
  'Chords marked as browser shortcuts only reach Agent Watch when it runs as an app window, because a normal browser tab handles them first.';
