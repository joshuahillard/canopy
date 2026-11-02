// Desktop-only window bar. The Tauri window has no native frame, so this draws the drag area and the window controls.
import { useEffect, useState } from 'react';
import { Copy, Minus, Square, X } from 'lucide-react';

type Internals = { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
const internals = (): Internals | undefined =>
  typeof window === 'undefined' ? undefined : (window as unknown as { __TAURI_INTERNALS__?: Internals }).__TAURI_INTERNALS__;

export const inDesktopApp = () => !!internals();
const isMac = () => /Mac/i.test(navigator.platform || navigator.userAgent);
const call = (cmd: string) => internals()?.invoke(`plugin:window|${cmd}`, { label: 'main' });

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
  const btn = (label: string, run: () => void, icon: React.ReactNode, cls = '') => (
    <button type="button" className={`aw-tb-btn ${cls}`} aria-label={label} title={label} onClick={run} data-tauri-drag-region="false">{icon}</button>
  );
  return (
    <header className={`aw-titlebar${mac ? ' is-mac' : ''}`} data-tauri-drag-region onDoubleClick={toggle}>
      <span className="aw-tb-title" data-tauri-drag-region>Canopy</span>
      {!mac && (
        <div className="aw-tb-controls" onDoubleClick={(e) => e.stopPropagation()}>
          {btn('Minimize', () => void call('minimize'), <Minus size={16} aria-hidden />)}
          {btn(maxed ? 'Restore' : 'Maximize', toggle, maxed ? <Copy size={14} aria-hidden /> : <Square size={13} aria-hidden />)}
          {btn('Close', () => void call('close'), <X size={16} aria-hidden />, 'is-close')}
        </div>
      )}
    </header>
  );
}
