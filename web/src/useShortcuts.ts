import { useEffect, useRef } from 'react';
import { DEFAULT_BINDINGS, eventToKeys, resolveBindings } from './shortcuts';
import type { ActionId, Overrides } from './shortcuts';

export type Handlers = Partial<Record<ActionId, () => void>>;
export const COMMAND_EVENT = 'agentwatch:command';

export function isAppWindow(): boolean {
  return ['standalone', 'minimal-ui', 'window-controls-overlay', 'fullscreen'].some(
    (m) => window.matchMedia(`(display-mode: ${m})`).matches,
  );
}

function isEditable(el: Element | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName);
}

export function useShortcuts(handlers: Handlers, overrides: Overrides): void {
  const handlersRef = useRef(handlers);
  const overridesRef = useRef(overrides);
  handlersRef.current = handlers;
  overridesRef.current = overrides;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (document.body.dataset.awCapturing === '1') return;
      if (e.isComposing) return;
      const keys = eventToKeys(e);
      if (!keys) return;
      if (e.repeat && !keys.startsWith('Arrow', keys.lastIndexOf('+') + 1)) return;

      let id: ActionId | undefined;
      for (const [action, k] of Object.entries(resolveBindings(overridesRef.current))) {
        if (k && k === keys) { id = action as ActionId; break; }
      }
      if (!id) return;
      const binding = DEFAULT_BINDINGS.find((b) => b.id === id);
      if (binding?.scope && !document.querySelector(binding.scope)) return;
      if (binding?.notInText && isEditable(document.activeElement)) return;

      // The Canopy sheet covers the chat: only app keys pass it, and its own Escape never reaches Stop.
      if (document.querySelector('[data-sheet]') && !id.startsWith('app.')) return;
      // With a dialog open, the palette key only closes the palette itself; it never stacks over another dialog.
      const dialog = document.querySelector('[role="dialog"]:not([data-sheet]),[aria-modal="true"]:not([data-sheet])');
      if (dialog && (id !== 'app.palette' || dialog.getAttribute('aria-label') !== 'Command palette')) return;
      // An open menu or list owns Enter, Escape and single keys; Send and j/k wait until it closes.
      if (document.querySelector('[role="menu"],[role="listbox"]') && (/Enter$/.test(keys) || !keys.includes('+'))) return;
      if (isEditable(document.activeElement) && keys !== 'Escape' && !/^(Mod|Alt)[+]/.test(keys)) return;
      // In a text box, Escape belongs to that box (clear, close find); only the composer's Escape stops a turn.
      if (keys === 'Escape' && document.querySelector('[data-escape-owner]')) return;
      if (keys === 'Escape' && isEditable(document.activeElement) && !(document.activeElement as HTMLElement).matches('[data-composer]')) return;

      // Escape also closes menus, popovers and pages, so it runs the action and keeps travelling.
      if (keys !== 'Escape') {
        e.preventDefault();
        e.stopPropagation();
      }
      const fn = handlersRef.current[id];
      if (fn) fn();
      else window.dispatchEvent(new CustomEvent(COMMAND_EVENT, { detail: { id } }));
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}
