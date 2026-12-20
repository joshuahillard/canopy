import { PanelRightClose } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { FlowPanel, WORKERS_FAILED, WorkersLoading } from './FlowPanel';
import { PrStrip } from './PrStrip';
import { Explorer } from './Explorer';
import { emptyState, reduce, type HookEvent, type Session } from './shared';
import { listEvents, liveIdFromKey } from './api';
import { useLiveSessions } from './useSession';
import { useServerStatus } from './useLive';
import { IconButton, Segmented } from './ui';
import { useAccountOf } from './customers/accounts';
import { AccountContext } from './customers/AccountContext';
import { trapTab } from './ui/GlassOverlay';

// An Account request that arrives before the panel is mounted (the strip opens the panel first) is kept for the first render.
let wantAccount = false;
window.addEventListener('canopy:account-panel', () => { wantAccount = true; });

const MOCK = new URLSearchParams(location.search).get('mock') === '1';

/** Loads one chat's hook events while the live state does not carry it yet; null until that load settles. Kept per
 * chat key, so another chat's load never counts as this one's. */
function useChatHistory(key: string | null): { key: string; session: Session | null; failed: boolean } | null {
  const [load, setLoad] = useState<{ key: string; session: Session | null; failed: boolean } | null>(null);
  useEffect(() => {
    if (!key) return;
    const cut = key.lastIndexOf(':');
    const host = key.slice(0, cut), id = key.slice(cut + 1);
    const controller = new AbortController();
    (async () => {
      const events: HookEvent[] = [];
      let cursor = { since: new Date(0).toISOString(), offset: '0' };
      for (;;) {
        const page = await listEvents(cursor, { session_id: id, host }, controller.signal);
        events.push(...page.events);
        cursor = page.cursor;
        if (page.events.length < 2000) return events;
      }
    })().then(
      events => setLoad({ key, failed: false, session: events.filter(e => e.host === host && e.session_id === id).reduce((s, e) => reduce(s, e), emptyState()).sessions[key] ?? null }),
      () => { if (!controller.signal.aborted) setLoad({ key, failed: true, session: null }); },
    );
    return () => controller.abort();
  }, [key]);
  return load?.key === key ? load : null;
}

export function RightPanel({ session, open, modal, follow, onClose }: { session: Session | null; open: boolean; modal: boolean; follow?: boolean; onClose: () => void }) {
  const rootRef = useRef<HTMLElement>(null);
  const [tab, setTab] = useState<'workers' | 'account'>(() => (wantAccount ? 'account' : 'workers'));
  useEffect(() => {
    if (wantAccount) { wantAccount = false; setTab('account'); }
    const on = () => { wantAccount = false; setTab('account'); };
    window.addEventListener('canopy:account-panel', on);
    return () => window.removeEventListener('canopy:account-panel', on);
  }, []);
  const { sessions } = useLiveSessions();
  const status = useServerStatus();
  const chatKey = new URLSearchParams(location.search).get('chat');
  const liveKey = liveIdFromKey(chatKey);
  const managed = sessions.find(s => s.id === liveKey);
  // The chat's hook session: the URL key itself, or the managed chat's Claude session once it has one.
  const hookKey = liveKey ? (managed?.claudeSessionId ? `${managed.host}:${managed.claudeSessionId}` : null) : chatKey;
  // Workers load until this chat's own data arrives: the live state carries it, or its event history has loaded.
  const history = useChatHistory(open && !session && !MOCK ? hookKey : null);
  const load = session || MOCK ? undefined
    : history ? (history.failed ? 'failed' : undefined)
    : hookKey ? 'loading'
    : liveKey && !managed && status === 'loading' ? 'loading' : undefined;
  const current = session ?? history?.session ?? (managed ? {
    ...reduce(emptyState(), { event: 'SessionStart', session_id: managed.claudeSessionId ?? managed.id, host: managed.host, ts: managed.created, model: managed.model ?? undefined, cwd: managed.cwd }).sessions[`${managed.host}:${managed.claudeSessionId ?? managed.id}`],
    key: `live:${managed.id}`, last_seen: managed.updated,
    status: managed.status === 'working' || managed.status === 'starting' ? 'working' : managed.status === 'waiting' ? 'waiting' : 'idle',
  } as Session : null);
  const account = useAccountOf()(current?.cwd);
  const opened = useRef(open);
  const opener = useRef<HTMLElement | null>(null);
  const openNow = useRef(open);
  openNow.current = open;
  // Runs again when the panel switches between docked and modal sheet while open, so a new sheet takes focus like any dialog.
  useLayoutEffect(() => {
    if (!open) return;
    const root = rootRef.current;
    const active = document.activeElement as HTMLElement | null;
    if (!root?.contains(active)) opener.current = active;
    // Focus follows a panel the user opens, not one restored on page load; a modal sheet always takes it.
    if (!opened.current || modal) root?.focus();
    opened.current = true;
    return () => {
      if (openNow.current) return; // only the mode changed; focus stays in the panel
      opened.current = false;
      const active = document.activeElement;
      if (active !== document.body && !root?.contains(active)) return;
      const prev = opener.current;
      // The chat's open button remounts after the panel closes, so look for it on the next frame.
      requestAnimationFrame(() => {
        if (prev && prev !== document.body && prev.isConnected && !root?.contains(prev)) prev.focus();
        else document.querySelector<HTMLElement>('.aw-canopy-opener')?.focus();
      });
    };
  }, [open, modal]);
  if (!open) return null;
  // As a sheet over the chat it is modal: Tab stays inside, and Escape closes it once an inner card or menu has had its turn.
  const sheet = modal ? {
    role: 'dialog', 'aria-modal': true, 'data-sheet': '',
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); onClose(); }
      else trapTab(e, e.currentTarget);
    },
  } : {};
  return <aside ref={rootRef} tabIndex={-1} aria-label="Canopy panel" {...sheet} className="outline-none flex h-full min-h-0 min-w-0 shrink-0 flex-col border-l border-border bg-surface" style={{ width: 'min(var(--panel-w, 300px), 100vw)' }}>
    {current && account && <div className="shrink-0 p-2"><Segmented label="Panel" value={tab} onChange={setTab} options={[{ value: 'workers', label: 'Workers' }, { value: 'account', label: 'Account' }]} /></div>}
    {current && account && tab === 'account' ? <div className="min-h-0 flex-1 overflow-y-auto"><AccountContext folder={account.folder} /></div>
      : current ? <><div className="min-h-0 flex-1"><FlowPanel key={current.key} session={current} load={load} follow={follow} onClose={onClose} /></div><PrStrip key={current.key} branch={current.git_branch} cwd={current.cwd} />{current.cwd && <Explorer cwd={current.cwd} />}</>
      : <>
        <div className="flex h-9 shrink-0 items-center justify-between border-b border-border pl-3 pr-1">
          <span className="text-[13px] font-medium text-text">Canopy</span>
          <IconButton icon={PanelRightClose} label="Collapse Canopy" onClick={onClose} />
        </div>
        {chatKey && load === 'loading' ? <WorkersLoading />
          : <p role={chatKey && load === 'failed' ? 'alert' : undefined} className="p-4 text-[13px] text-text-2">{!chatKey ? 'Open a chat to see its workers.' : load === 'failed' ? `${WORKERS_FAILED}.` : 'No workers in this chat'}</p>}
      </>}
  </aside>;
}
