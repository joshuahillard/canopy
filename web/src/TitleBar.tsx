// Desktop-only window controls. The Tauri window has no native frame: the controls float at the right end of the app's own top row,
// and blank space in that row drags the window (double-click maximizes).
import { useEffect, useState } from 'react';
import { Copy, Minimize2, Minus, Square, X } from 'lucide-react';

type Internals = { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
const internals = (): Internals | undefined =>
  typeof window === 'undefined' ? undefined : (window as unknown as { __TAURI_INTERNALS__?: Internals }).__TAURI_INTERNALS__;

export const inDesktopApp = () => !!internals();
export const isMac = () => /Mac/i.test(navigator.platform || navigator.userAgent);
const ROW_H = 44;
const call = (cmd: string) => internals()?.invoke(`plugin:window|${cmd}`, { label: 'main' });

/** macOS hides the traffic lights and menu bar in full screen; on an external display they may never come back, so the page keeps its own way out. */
function MacFullscreenExit() {
  const [full, setFull] = useState(false);
  useEffect(() => {
    let alive = true;
    const sync = () => { void call('is_fullscreen')?.then((v) => { if (alive) setFull(!!v); }).catch(() => {}); };
    sync();
    window.addEventListener('resize', sync);
    return () => { alive = false; window.removeEventListener('resize', sync); };
  }, []);
  if (!full) return null;
  return <header className="aw-titlebar">
    <button type="button" className="aw-tb-btn" aria-label="Exit full screen" title="Exit full screen (Ctrl+Cmd+F)"
      onClick={() => void internals()?.invoke('plugin:window|set_fullscreen', { label: 'main', value: false }).catch(() => {})}><Minimize2 size={14} aria-hidden /></button>
  </header>;
}

export default function TitleBar() {
  const mac = isMac();
  const [maxed, setMaxed] = useState(false);
  useEffect(() => {
    if (mac) return;
    let alive = true;
    const sync = () => { void call('is_maximized')?.then((v) => { if (alive) setMaxed(!!v); }).catch(() => {}); };
    sync();
    window.addEventListener('resize', sync);
    return () => { alive = false; window.removeEventListener('resize', sync); };
  }, [mac]);
  const toggle = () => { void call('toggle_maximize')?.catch(() => {}); };
  useEffect(() => {
    // Blank space in the top row (not a control, tab or field) drags the window; a double click there maximizes.
    const blank = (e: MouseEvent) => {
      const t = e.target as Element | null;
      if (!t || e.button !== 0 || e.clientY >= ROW_H) return false;
      if (!t.closest('.aw-nav-head, .aw-tabbar, .aw-panel-inner')) return false;
      return !t.closest('button, a, input, textarea, select, [role="tab"], [role="button"], [contenteditable="true"], [role="dialog"], .aw-tab-item');
    };
    const down = (e: MouseEvent) => { if (e.detail === 1 && blank(e)) void call('start_dragging')?.catch(() => {}); };
    const dbl = (e: MouseEvent) => { if (blank(e)) toggle(); };
    document.addEventListener('mousedown', down);
    document.addEventListener('dblclick', dbl);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('dblclick', dbl); };
  }, []);
  if (mac) return <MacFullscreenExit />;
  const btn = (label: string, run: () => void, icon: React.ReactNode, cls = '') => (
    <button type="button" className={`aw-tb-btn ${cls}`} aria-label={label} title={label} onClick={run}>{icon}</button>
  );
  return (
    <header className="aw-titlebar">
      {btn('Minimize', () => void call('minimize'), <Minus size={16} aria-hidden />)}
      {btn(maxed ? 'Restore' : 'Maximize', toggle, maxed ? <Copy size={14} aria-hidden /> : <Square size={13} aria-hidden />)}
      {btn('Close', () => void call('close'), <X size={16} aria-hidden />, 'is-close')}
    </header>
  );
}
