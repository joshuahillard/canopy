import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { ArrowLeftToLine, ArrowRightToLine, ClipboardCopy, Columns2, X, XCircle, ExternalLink, FilePlus, Link2, RefreshCw, Search, Settings, SquareArrowOutUpRight } from 'lucide-react';
import { chatKeyOf, classify, keyInit, place } from './contextMenuLogic.ts';
import { formatKeys, resolveBindings } from '../shortcuts';
import { readSettings } from '../Settings';

interface Choice { label: string; icon: ReactNode; run: () => void }
interface Open { x: number; y: number; choices: Choice[] }

const W = 200;
const ico = (I: typeof Search) => <I size={14} aria-hidden />;
const copy = (text: string) => { void navigator.clipboard?.writeText(text).catch(() => {}); };
const chatUrl = (key: string) => `${location.origin}${location.pathname}?chat=${encodeURIComponent(key)}`;

function choicesFor(target: HTMLElement): Choice[] | null {
  const sel = window.getSelection()?.toString() ?? '';
  const kind = classify({ closest: (s) => target.closest(s), selection: sel });
  if (kind === 'skip') return null;
  const tabId = target.closest<HTMLElement>('[role="tab"]')?.id;
  if (kind === 'chat' && tabId?.startsWith('aw-tab-')) {
    const key = decodeURIComponent(tabId.slice(7));
    const close = (mode: string) => () => window.dispatchEvent(new CustomEvent('canopy:close-tabs', { detail: { key, mode } }));
    return [
      { label: 'Close', icon: ico(X), run: close('this') },
      { label: 'Close all but this', icon: ico(Columns2), run: close('others') },
      { label: 'Close to the right', icon: ico(ArrowRightToLine), run: close('right') },
      { label: 'Close to the left', icon: ico(ArrowLeftToLine), run: close('left') },
      { label: 'Close all tabs', icon: ico(XCircle), run: close('all') },
    ];
  }
  if (kind === 'chat') {
    const key = chatKeyOf(target.closest<HTMLElement>('[role="tab"], [data-chat]')!);
    if (key) return [
      { label: 'Open', icon: ico(ExternalLink), run: () => window.dispatchEvent(new CustomEvent('canopy:open-chat', { detail: key })) },
      { label: 'Open in new tab', icon: ico(SquareArrowOutUpRight), run: () => { window.open(chatUrl(key), '_blank', 'noopener'); } },
      { label: 'Copy chat link', icon: ico(Link2), run: () => copy(chatUrl(key)) },
    ];
  }
  if (kind === 'link') {
    const a = target.closest<HTMLAnchorElement>('a[href]')!;
    return [
      { label: 'Open', icon: ico(ExternalLink), run: () => { a.click(); } },
      { label: 'Copy link', icon: ico(Link2), run: () => copy(a.href) },
    ];
  }
  if (kind === 'selection') return [{ label: 'Copy', icon: ico(ClipboardCopy), run: () => copy(sel) }];
  if (kind === 'message') {
    const m = target.closest<HTMLElement>('[data-message-id]')!;
    return [{ label: 'Copy message text', icon: ico(ClipboardCopy), run: () => copy(m.innerText) }];
  }
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  // The palette's current keys, so a rebound shortcut still opens it and the label shows Cmd on a Mac.
  const palette = resolveBindings(readSettings().bindings)['app.palette'];
  const search = keyInit(palette, mac);
  return [
    { label: 'New chat', icon: ico(FilePlus), run: () => window.dispatchEvent(new CustomEvent('canopy:new-chat', { detail: {} })) },
    ...(search ? [{ label: `Search (${formatKeys(palette)})`, icon: ico(Search), run: () => window.dispatchEvent(new KeyboardEvent('keydown', search)) }] : []),
    { label: 'Settings', icon: ico(Settings), run: () => window.dispatchEvent(new CustomEvent('canopy:open-settings', { detail: 'appearance' })) },
    { label: 'Reload', icon: ico(RefreshCw), run: () => location.reload() },
  ];
}

export function ContextMenuHost() {
  const [menu, setMenu] = useState<Open | null>(null);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState({ left: 0, top: 0 });
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setMenu(null), []);

  useEffect(() => {
    const onCtx = (e: MouseEvent) => {
      if (e.defaultPrevented || !(e.target instanceof HTMLElement)) return;
      const choices = choicesFor(e.target);
      if (!choices) return;
      e.preventDefault();
      setActive(0);
      setPos({ left: e.clientX, top: e.clientY });
      setMenu({ x: e.clientX, y: e.clientY, choices });
    };
    document.addEventListener('contextmenu', onCtx);
    return () => document.removeEventListener('contextmenu', onCtx);
  }, []);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: Event) => { if (!ref.current?.contains(e.target as Node)) close(); };
    document.addEventListener('mousedown', onDown, true);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
    };
  }, [menu, close]);

  useLayoutEffect(() => {
    if (!menu || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    setPos(place(menu.x, menu.y, r.width, r.height, window.innerWidth, window.innerHeight));
    ref.current.focus();
  }, [menu]);

  if (!menu) return null;
  const n = menu.choices.length;
  // The menu leaves the page first: useShortcuts ignores single keys and Enter while a menu is open.
  const pick = (c: Choice) => { flushSync(close); c.run(); };
  const onKey = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % n); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + n) % n); }
    else if (e.key === 'Home') { e.preventDefault(); setActive(0); }
    else if (e.key === 'End') { e.preventDefault(); setActive(n - 1); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(menu.choices[active]); }
    else if (e.key === 'Tab') { e.preventDefault(); close(); }
  };

  return createPortal(
    <div
      ref={ref}
      role="menu"
      data-floating=""
      className="glass"
      aria-label="Context menu"
      tabIndex={-1}
      onKeyDown={onKey}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        position: 'fixed', left: pos.left, top: pos.top, width: W, zIndex: 80, padding: 4, borderRadius: 6, fontSize: 13, outline: 'none',
      }}
    >
      {menu.choices.map((c, i) => (
        <button
          key={c.label}
          type="button"
          role="menuitem"
          tabIndex={-1}
          onMouseEnter={() => setActive(i)}
          onClick={() => pick(c)}
          style={{
            display: 'flex', alignItems: 'center', gap: 8, width: '100%', height: 28, padding: '0 8px', borderRadius: 4, fontSize: 13, textAlign: 'left',
            color: 'var(--text)', background: i === active ? 'rgba(127,127,127,0.18)' : 'transparent', border: 0, cursor: 'default',
          }}
        >
          <span style={{ color: 'var(--text-2)', display: 'inline-flex' }}>{c.icon}</span>
          {c.label}
        </button>
      ))}
    </div>,
    document.body,
  );
}
