import { X } from 'lucide-react';
import type { State } from './shared';
import { Chat } from './Chat';
import { cleanTitle } from './sessions';
import { statusColor } from './StatusBadge';
import { IconButton } from './ui';

type Side = 'left' | 'right';

function Pane({ state, live, k, side, focused, split, onFocus, onClose, onOpenTree, onSplit }: {
  state: State; live: boolean; k: string; side: Side; focused: boolean; split: boolean;
  onFocus: (side: Side) => void; onClose?: () => void; onOpenTree: () => void; onSplit?: () => void;
}) {
  const s = state.sessions[k] ?? null;
  return (
    <section
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      style={split ? { boxShadow: `inset 0 1px 0 ${focused ? 'var(--accent-fill)' : 'transparent'}` } : undefined}
      onMouseDownCapture={() => onFocus(side)}
      onFocusCapture={() => onFocus(side)}
    >
      {onClose && (
        <div className="flex h-7 shrink-0 items-center px-1">
          <div className="flex-1" />
          <IconButton icon={X} label="Close pane" onClick={onClose} />
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        <Chat session={s} sessionKey={k} active={focused} state={state} live={live} onOpenTree={onOpenTree} onSplit={onSplit} />
      </div>
    </section>
  );
}

function Picker({ state, onPick, onClose, onFocus, focused }: {
  state: State; onPick: (key: string) => void; onClose: () => void;
  onFocus: (side: Side) => void; focused: boolean;
}) {
  const list = Object.values(state.sessions).sort((a, b) => b.last_seen.localeCompare(a.last_seen));
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col" onMouseDownCapture={() => onFocus('right')}>
      <header className="flex h-8 shrink-0 items-center gap-2 border-b border-border px-3">
        <span className={`min-w-0 flex-1 truncate text-[13px] ${focused ? 'text-accent-text' : 'text-text'}`}>
          Choose a session
        </span>
        <IconButton icon={X} label="Close pane" onClick={onClose} />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-1">
        {list.length === 0 && <div className="p-3 text-[13px] text-text-3">No sessions yet.</div>}
        {list.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => onPick(s.key)}
            className="flex h-8 w-full items-center gap-2 rounded-[6px] bg-transparent px-2 text-left text-[13px] text-text hover:bg-hover"
          >
            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: statusColor(s.status) }} />
            <span className="min-w-0 flex-1 truncate">{cleanTitle(s.ask)}</span>
            <span className="shrink-0 text-xs text-text-3">{s.host}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

export function Panes(p: {
  state: State; live: boolean; left: string; right: string | null; focused: Side;
  onFocus: (side: Side) => void; onCloseRight: () => void; onPickRight: (key: string) => void;
  onOpenTree: () => void; onSplit: () => void;
}) {
  return (
    <div className="flex h-full min-h-0 w-full">
      <Pane state={p.state} live={p.live} k={p.left} side="left" focused={p.focused === 'left'} split={p.right !== null} onFocus={p.onFocus} onOpenTree={p.onOpenTree} onSplit={p.right === null ? p.onSplit : undefined} />
      {p.right !== null && <div className="w-px shrink-0 bg-border" />}
      {p.right === '' && (
        <Picker state={p.state} onPick={p.onPickRight} onClose={p.onCloseRight} onFocus={p.onFocus} focused={p.focused === 'right'} />
      )}
      {p.right && (
        <Pane state={p.state} live={p.live} k={p.right} side="right" focused={p.focused === 'right'} split onFocus={p.onFocus} onClose={p.onCloseRight} onOpenTree={p.onOpenTree} />
      )}
    </div>
  );
}
