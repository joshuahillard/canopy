import { useEffect, useRef, useState } from 'react';
import { Keyboard, X } from 'lucide-react';
import { GlassOverlay, IconButton } from '../ui';
import { DEFAULT_BINDINGS, eventToKeys, formatKeys, resolveBindings, type Overrides } from '../shortcuts';
import { COMMAND_EVENT } from '../useShortcuts';
import { startTour } from './Tour';
import { PromptsDialog } from './SlashPrompts';
import { PROMPTS_EVENT } from './commands';
import { digitTabNumber } from './keys';

const MOD = formatKeys('Mod');
const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

/** Keys that are fixed in code rather than rebindable, listed so the sheet is complete. */
const FIXED: { group: string; label: string; keys: string }[] = [
  { group: 'Navigate', label: 'Go to tab 1 to 8 (Alt+1 to 8 in a browser)', keys: `${MOD}+1 to 8` },
  { group: 'Navigate', label: 'Go to the last tab', keys: `${MOD}+9` },
  { group: 'Navigate', label: 'Next or previous tab', keys: `${MOD}+Tab, ${MOD}+Shift+Tab` },
  { group: 'Navigate', label: 'Close tab', keys: `${MOD}+W` },
  { group: 'Navigate', label: 'Move through a list or menu', keys: '↑ ↓ Home End' },
  { group: 'Navigate', label: 'Select several chats', keys: `${MOD}+click, Shift+click, or x` },
  { group: 'Navigate', label: 'Move between board cards', keys: '↑ ↓ ← → Home End' },
  { group: 'Session', label: 'New line in a message', keys: 'Shift+Enter' },
  { group: 'Session', label: 'Saved prompts', keys: '/ at the start of a message' },
  { group: 'App', label: 'Close a dialog or menu', keys: 'Esc' },
];

/** Move to the next or previous chat tile in the visible list order. */
function stepChat(delta: number) {
  const tiles = [...document.querySelectorAll<HTMLElement>('.aw-list [data-chat]')];
  if (!tiles.length) return;
  const i = tiles.findIndex((t) => t.getAttribute('aria-current') === 'true');
  const next = tiles[i < 0 ? (delta > 0 ? 0 : tiles.length - 1) : Math.max(0, Math.min(tiles.length - 1, i + delta))];
  next.click();
  next.scrollIntoView({ block: 'nearest' });
}

/** Mod+1 to 8 picks that tab, Mod+9 the last one. Off Mac, Alt+digit works too (browser tabs keep Ctrl+digit), but never inside a text box. */
function digitTab(e: KeyboardEvent) {
  const el = document.activeElement as HTMLElement | null;
  const editable = !!el?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName ?? '');
  const n = digitTabNumber(e, MAC, editable);
  if (!n) return;
  if (document.querySelector('[role="dialog"],[aria-modal="true"]')) return;
  const tabs = [...document.querySelectorAll<HTMLElement>('.aw-tabbar button.aw-tab[role="tab"]')];
  const tab = n === 9 ? tabs.at(-1) : tabs[n - 1];
  if (!tab) return;
  e.preventDefault();
  e.stopPropagation();
  tab.click();
}

/** The ? sheet plus the j, k and digit-tab keys. Mount once. */
export function KeyboardHelp({ bindings }: { bindings: Overrides }) {
  const [open, setOpen] = useState(false);
  const [prompts, setPrompts] = useState(false);
  useEffect(() => {
    const show = () => setPrompts(true);
    window.addEventListener(PROMPTS_EVENT, show);
    return () => window.removeEventListener(PROMPTS_EVENT, show);
  }, []);
  const helpKeys = useRef('');
  helpKeys.current = resolveBindings(bindings)['app.help'];
  useEffect(() => {
    // Some layouts type ? without Shift+/; the character itself opens the sheet too.
    const onQuestion = (e: KeyboardEvent) => {
      if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey || eventToKeys(e) === helpKeys.current) return;
      const el = document.activeElement as HTMLElement | null;
      if (el?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el?.tagName ?? '')) return;
      if (document.querySelector('[role="dialog"],[aria-modal="true"]')) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', onQuestion, true);
    const onCommand = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (id === 'app.help') setOpen((o) => !o);
      else if (id === 'nav.next') stepChat(1);
      else if (id === 'nav.prev') stepChat(-1);
    };
    window.addEventListener(COMMAND_EVENT, onCommand);
    window.addEventListener('keydown', digitTab, true);
    return () => { window.removeEventListener(COMMAND_EVENT, onCommand); window.removeEventListener('keydown', digitTab, true); window.removeEventListener('keydown', onQuestion, true); };
  }, []);
  const keys = resolveBindings(bindings);
  const rows = [...DEFAULT_BINDINGS.map((b) => ({ group: b.group, label: b.label, keys: formatKeys(keys[b.id]) })), ...FIXED];
  const groups = ['Navigate', 'Session', 'App'];
  return <>
  <PromptsDialog open={prompts} onClose={() => setPrompts(false)} />
  <GlassOverlay open={open} onClose={() => setOpen(false)} label="Keyboard shortcuts" className="aw-keys-sheet">
    <div className="flex items-center gap-2 border-b border-border px-5 py-3.5">
      <Keyboard size={16} className="text-text-3" aria-hidden />
      <h2 className="flex-1 text-[length:var(--fs-title)] font-semibold text-text">Keyboard shortcuts</h2>
      <IconButton icon={X} label="Close" onClick={() => setOpen(false)} />
    </div>
    <div tabIndex={0} role="region" aria-label="Keyboard shortcut list" className="grid max-h-[70vh] gap-x-8 gap-y-5 overflow-y-auto px-5 py-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--focus-ring)] sm:grid-cols-2">
      {groups.map((g) => <section key={g} aria-label={g} className={g === 'Navigate' ? 'sm:row-span-2' : ''}>
        <h3 className="pb-1.5 text-[length:var(--fs-meta)] font-medium uppercase tracking-wide text-text-3">{g}</h3>
        <dl className="flex flex-col">
          {rows.filter((r) => r.group === g).map((r) => <div key={r.label} className="flex items-baseline justify-between gap-4 border-b border-border/60 py-1.5 last:border-0">
            <dt className="text-[length:var(--fs-body)] text-text-2">{r.label}</dt>
            <dd className="shrink-0"><kbd className="nk-kbd">{r.keys}</kbd></dd>
          </div>)}
        </dl>
      </section>)}
    </div>
    <div className="flex items-center gap-3 border-t border-border px-5 py-2.5 text-[length:var(--fs-meta)] text-text-3">
      <p className="flex-1">Change keys in Settings, Shortcuts. Single-letter keys work when no text box has focus.</p>
      <button type="button" className="nk-btn nk-btn-ghost" onClick={() => { setOpen(false); startTour(); }}>Take the tour</button>
    </div>
  </GlassOverlay>
  </>;
}
