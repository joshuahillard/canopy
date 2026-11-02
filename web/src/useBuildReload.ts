import { useEffect } from 'react';

const typing = () => {
  const el = document.activeElement as HTMLElement | null;
  return !!el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.isContentEditable) && !!((el as HTMLInputElement).value ?? el.textContent);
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
        if (pending && !typing()) location.reload();
      } catch { /* server restarting */ }
    };
    void tick();
    const t = setInterval(tick, everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
}
