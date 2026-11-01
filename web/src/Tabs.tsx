import { Home, X, Columns2, PanelRight } from 'lucide-react';
import { IconButton } from './ui';
import { statusColor } from './StatusBadge';
import type { State } from './shared';
import { cleanTitle } from './sessions';

export const tabId = (key: string) => `tab-${key}`;

export function Tabs(p: {
  state: State;
  tabs: string[];
  active: string;
  onActivate: (key: string) => void;
  onClose: (key: string) => void;
  split: boolean;
  onToggleSplit: () => void;
  rightOpen: boolean;
  onToggleRight: () => void;
}) {
  const order = ['home', ...p.tabs];
  const wrapCls = (on: boolean) =>
    `group flex h-9 shrink-0 items-center border-r border-border select-none ${
      on ? 'bg-raised text-text border-b border-b-transparent' : 'text-text-2 hover:bg-hover'
    }`;
  const tabBtnCls = 'flex h-9 items-center gap-2 pl-3 text-[13px] cursor-pointer';

  const go = (key: string) => {
    p.onActivate(key);
    document.getElementById(tabId(key))?.focus();
  };
  const onKey = (e: React.KeyboardEvent, key: string) => {
    const i = order.indexOf(key);
    let next: string | null = null;
    if (e.key === 'ArrowRight') next = order[(i + 1) % order.length];
    else if (e.key === 'ArrowLeft') next = order[(i - 1 + order.length) % order.length];
    else if (e.key === 'Home') next = order[0];
    else if (e.key === 'End') next = order[order.length - 1];
    else if (e.key === 'Delete' && key !== 'home') {
      e.preventDefault();
      p.onClose(key);
      return;
    }
    if (next === null) return;
    e.preventDefault();
    go(next);
  };

  return (
    <div className="flex h-9 shrink-0 items-stretch border-b border-border bg-bg">
      <div role="tablist" aria-label="Open sessions" className="flex min-w-0 flex-1 overflow-x-auto overflow-y-hidden">
        <div className={wrapCls(p.active === 'home')}>
          <button
            type="button"
            role="tab"
            id={tabId('home')}
            aria-selected={p.active === 'home'}
            aria-controls="tabpanel"
            tabIndex={p.active === 'home' ? 0 : -1}
            className={`${tabBtnCls} pr-3`}
            onClick={() => p.onActivate('home')}
            onKeyDown={(e) => onKey(e, 'home')}
          >
            <Home size={16} />
            <span>Home</span>
          </button>
        </div>
        {p.tabs.map((key) => {
          const s = p.state.sessions[key];
          const on = p.active === key;
          const title = s ? cleanTitle(s.ask) : 'Session gone';
          const status = s ? s.status : 'ended';
          return (
            <div key={key} className={wrapCls(on)}>
              <button
                type="button"
                role="tab"
                id={tabId(key)}
                aria-selected={on}
                aria-controls="tabpanel"
                tabIndex={on ? 0 : -1}
                className={tabBtnCls}
                onClick={() => p.onActivate(key)}
                onKeyDown={(e) => onKey(e, key)}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    p.onClose(key);
                  }
                }}
                onMouseDown={(e) => {
                  if (e.button === 1) e.preventDefault();
                }}
              >
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: statusColor(status) }} />
                <span className="sr-only">{status}</span>
                <span className="max-w-[200px] truncate">{title}</span>
              </button>
              <button
                type="button"
                tabIndex={on ? 0 : -1}
                aria-label={`Close ${title}`}
                className={`mx-2 flex h-6 w-6 shrink-0 items-center justify-center rounded-[4px] hover:bg-hover focus-visible:opacity-100 group-focus-within:opacity-100 ${on ? '' : 'opacity-0 group-hover:opacity-100'}`}
                onClick={() => p.onClose(key)}
              >
                <X size={12} />
              </button>
            </div>
          );
        })}
      </div>
      <div className="flex shrink-0 items-center gap-1 px-2">
        <IconButton icon={Columns2} label="Split right (Ctrl+\)" active={p.split} disabled={p.active === 'home'} onClick={p.onToggleSplit} />
        <IconButton icon={PanelRight} label="Toggle right panel" active={p.rightOpen} onClick={p.onToggleRight} />
      </div>
    </div>
  );
}
