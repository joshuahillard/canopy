import { useEffect } from 'react';

/** Text that a reload would lose: any filled message box, a filled box you are typing in, or an open dialog. */
export const unsentText = (doc: Pick<Document, 'activeElement' | 'querySelector' | 'querySelectorAll'>) => {
  const el = doc.activeElement as HTMLElement | null;
  const nonText = ['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file', 'image', 'hidden'];
  if (el?.tagName === 'INPUT' ? !nonText.includes((el as HTMLInputElement).type) && (el as HTMLInputElement).value : el?.isContentEditable && el.textContent) return true;
  if (doc.querySelector('[role="dialog"],[aria-modal="true"]')) return true;
  return [...doc.querySelectorAll('textarea')].some((t) => t.value.trim() !== '');
};

/** Every open Canopy window (Edge app, Chrome tab) runs the build the server serves: when the build changes, the page
 *  reloads, waiting while you have text in a box so nothing you typed is lost. */
export function useBuildReload(everyMs = 15_000) {
  useEffect(() => {
    let first: number | null = null;
    let pending = false;
    const tick = async () => {
      try {
        if (!pending) {
          const v = await (await fetch('api/version', { cache: 'no-store' })).json();
          if (first === null) first = v.version;
          else if (v.version && v.version !== first) pending = true;
        }
        if (pending && !unsentText(document)) location.reload();
      } catch { /* server restarting */ }
    };
    void tick();
    const t = setInterval(tick, everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
}
