import { useEffect, useRef, type RefObject } from 'react';
import { moveSel } from './model';
import { COMMAND_EVENT } from '../useShortcuts';

export interface SystemsKeys {
  ids: string[]; selected: string | null;
  onMove: (id: string) => void; onOpen: (id: string) => void; onEscape: () => void;
  searchRef: RefObject<HTMLInputElement | null>;
}

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.matches('input, textarea') || t.isContentEditable);
// A focused button or link owns Enter, so the list only opens on Enter from elsewhere.
const control = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest('button, a[href], select, summary, [role=button], [role=link], [role=menuitem], [role=radio], [role=tab]');

/** Systems keyboard: arrows (and j/k where the list is a listbox) move, Enter opens, / searches, Esc backs out. Quiet while typing or a dialog is open. */
export function useSystemsKeys(props: SystemsKeys) {
  const ref = useRef(props);
  ref.current = props;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { ids, selected, onMove, onOpen, onEscape, searchRef } = ref.current;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (typing(e.target)) {
        if (e.key === 'Escape' && e.target === searchRef.current) { e.preventDefault(); searchRef.current?.blur(); }
        return;
      }
      if (document.querySelector('[role=dialog]')) return;
      const d = e.key === 'ArrowDown' || e.key === 'j' ? 1 : e.key === 'ArrowUp' || e.key === 'k' ? -1 : 0;
      if (d) { const id = moveSel(ids, selected, d); if (id) { e.preventDefault(); onMove(id); } }
      else if (e.key === 'Enter') { if (selected && !control(e.target)) { e.preventDefault(); onOpen(selected); } }
      else if (e.key === '/') { e.preventDefault(); searchRef.current?.focus(); }
      else if (e.key === 'Escape') onEscape();
    };
    // The app's capture-phase shortcuts take '/' (and j/k) unless a listbox is open; '/' still arrives as a command.
    const onCmd = (e: Event) => { if ((e as CustomEvent<{ id: string }>).detail.id === 'session.focusComposer') ref.current.searchRef.current?.focus(); };
    window.addEventListener('keydown', onKey);
    window.addEventListener(COMMAND_EVENT, onCmd);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener(COMMAND_EVENT, onCmd); };
  }, []);
}
