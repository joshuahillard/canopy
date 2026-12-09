import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCheck, Check, Clock, Layers, RefreshCw, ShieldCheck } from 'lucide-react';
import { safeHref } from '../safeHref';
import { ago } from '../sidebarRows';
import { Button, IconButton, Menu, PageHeader, Panel, Segmented } from '../ui';
import { leafIn, leafStagger, useReducedMotionLive } from '../ui/motion';
import { setNotifyState, useNotifications } from './api';
import { SNOOZE_ENTRIES, snoozeUntil, SourceMark, sourceName } from './sources';
import { URGENCIES, type NotifyAction, type NotifyItem, type Urgency } from './types';

const LANES: Record<Urgency, { title: string; empty: string }> = {
  now: { title: 'Now', empty: 'Nothing needs you right now' },
  today: { title: 'Today', empty: 'Nothing waiting for today' },
  fyi: { title: 'FYI', empty: 'Nothing new to note' },
};

interface Ops { done: (i: NotifyItem) => void; snooze: (i: NotifyItem, value: string) => void; read: (i: NotifyItem) => void }

function Card({ item, open, onToggle, ops, now }: { item: NotifyItem; open: boolean; onToggle: () => void; ops: Ops; now: number }) {
  const reduced = useReducedMotionLive();
  const variants = reduced ? { hidden: { opacity: 0 }, shown: { opacity: 1 }, exit: { opacity: 0 } } : leafIn;
  const merged = item.sources.length > 1;

  const run = (a: NotifyAction) => {
    if (a.id === 'done') ops.done(item);
    else if (a.id === 'open') {
      const href = safeHref(item.link);
      if (href) window.open(href, '_blank', 'noopener,noreferrer');
      ops.read(item);
    }
    // rerun, fix and draft are not wired yet.
  };
  const approvals = item.actions.filter((a) => a.approval);

  return (
    <motion.li variants={variants} exit="exit" className="nl-item">
      <div className="nl-card cg-glass-sm" data-notif-row data-unread={item.read ? undefined : ''} data-notif-detail={open ? '' : undefined}>
        <button type="button" className="nl-main" aria-expanded={open} onClick={onToggle}>
          <span className="nl-src" title={sourceName(item.source)}><SourceMark source={item.source} /></span>
          <span className="nl-text">
            <span className="nl-title">{item.title}</span>
            {item.body && <span className={open ? 'nl-body nl-body-full' : 'nl-body'}>{item.body}</span>}
            <span className="nl-meta">
              <span>{ago(Date.parse(item.createdAt) || now, now)}</span>
              {merged && <span className="nl-merged"><Layers size={12} aria-hidden />{item.sources.map(sourceName).join(', ')}</span>}
              {!item.read && <span className="nl-dot" role="img" aria-label="Unread" />}
            </span>
          </span>
        </button>
        {!open && (
          <div className="nl-quick">
            <IconButton icon={Check} label="Done" onClick={() => ops.done(item)} />
            <Menu iconOnly label="Snooze" trigger={<Clock size={16} />} entries={SNOOZE_ENTRIES} onSelect={(v) => ops.snooze(item, v)} width={190} />
          </div>
        )}
        {open && (
          <div className="nl-bar">
            {item.actions.map((a, i) => a.id === 'snooze'
              ? <Menu key={a.id} label={a.label} trigger={<><Clock size={14} aria-hidden />{a.label}</>} entries={SNOOZE_ENTRIES} onSelect={(v) => ops.snooze(item, v)} width={190} />
              : <Button key={a.id} variant={i === 0 ? 'primary' : 'default'} title={a.approval ? 'Opens as a draft you approve' : undefined} onClick={() => run(a)}>{a.label}</Button>)}
            {approvals.length > 0 && <span className="nl-approve"><ShieldCheck size={14} aria-hidden />Needs your approval: {approvals.map((a) => a.label).join(', ')}</span>}
          </div>
        )}
      </div>
    </motion.li>
  );
}

function Lane({ urgency, items, loading, openKey, setOpenKey, ops, now }: {
  urgency: Urgency; items: NotifyItem[]; loading: boolean; openKey: string; setOpenKey: (k: string) => void; ops: Ops; now: number;
}) {
  const reduced = useReducedMotionLive();
  const { title, empty } = LANES[urgency];
  const hot = items.some((i) => !i.read);
  return (
    <Panel glass padded={false} className={`nl-lane nl-lane-${urgency}${reduced ? ' nl-still' : ''}`}>
      <div className="nl-head" data-hot={urgency === 'now' && hot ? '' : undefined}>
        <h2 className="nl-name">{title}</h2>
        <span className="nl-count">{items.length}</span>
        {urgency === 'fyi' && <span className="nl-note">Goes to the daily digest</span>}
      </div>
      <div className="nl-scroll" role="region" aria-label={`${title} notifications`}>
        {loading ? <p role="status" className="nl-empty">Loading</p>
          : items.length === 0 ? <p className="nl-empty">{empty}</p>
          : (
            <motion.ul className="nl-list" variants={leafStagger} initial="hidden" animate="shown">
              <AnimatePresence initial={false}>
                {items.map((it) => (
                  <Card key={it.dedupeKey} item={it} now={now} ops={ops} open={openKey === it.dedupeKey} onToggle={() => { setOpenKey(openKey === it.dedupeKey ? '' : it.dedupeKey); if (!it.read) ops.read(it); }} />
                ))}
              </AnimatePresence>
            </motion.ul>
          )}
      </div>
    </Panel>
  );
}

type Filter = 'all' | 'unread';

export function NotificationsPage() {
  const { list, error, reload } = useNotifications();
  const [filter, setFilter] = useState<Filter>('all');
  const [openKey, setOpenKey] = useState('');
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [seen, setSeen] = useState<Set<string>>(new Set());

  // Items the server no longer lists are settled; forget them so a snoozed one can return.
  useEffect(() => {
    if (!list) return;
    const keys = new Set(list.items.map((i) => i.dedupeKey));
    setGone((g) => { const kept = [...g].filter((k) => keys.has(k)); return kept.length === g.size ? g : new Set(kept); });
  }, [list]);

  const add = (set: typeof setGone, key: string) => set((s) => new Set(s).add(key));
  const settle = (p: Promise<unknown>) => void p.catch(() => undefined).then(reload);
  const ops: Ops = {
    done: (i) => { add(setGone, i.dedupeKey); settle(setNotifyState(i.dedupeKey, 'done')); },
    snooze: (i, v) => {
      const until = snoozeUntil(v);
      if (!until) return;
      add(setGone, i.dedupeKey);
      settle(setNotifyState(i.dedupeKey, 'snooze', until));
    },
    read: (i) => { if (i.read || seen.has(i.dedupeKey)) return; add(setSeen, i.dedupeKey); settle(setNotifyState(i.dedupeKey, 'read')); },
  };

  const live = useMemo(() => (list?.items ?? []).filter((i) => !gone.has(i.dedupeKey)).map((i) => (seen.has(i.dedupeKey) ? { ...i, read: true } : i)), [list, gone, seen]);
  const unread = live.filter((i) => !i.read);
  const shown = filter === 'unread' ? unread : live;
  const now = Date.now();
  const snoozed = list?.snoozed ?? 0;
  const markAll = () => {
    unread.forEach((i) => add(setSeen, i.dedupeKey));
    settle(Promise.all(unread.map((i) => setNotifyState(i.dedupeKey, 'read'))));
  };

  return (
    <main id="main" tabIndex={-1} aria-label="Notifications" className="nl-page relative isolate flex h-full flex-col p-[var(--space-6)]">
      <div className="dg-field-pin !absolute !-z-10 inset-x-0 top-0" aria-hidden><div className="dg-field" /></div>
      <PageHeader
        title="Notifications"
        subtitle={list ? `${unread.length} unread · ${snoozed} snoozed` : undefined}
        actions={<>
          <Segmented<Filter> label="Filter notifications" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'unread', label: 'Unread' }]} />
          <IconButton icon={CheckCheck} label="Mark all read" disabled={unread.length === 0} onClick={markAll} />
          <IconButton icon={RefreshCw} label="Refresh" onClick={reload} />
        </>}
      />
      {error && <p role="alert" className="nl-error">Could not load notifications. {error}</p>}
      <div className="nl-lanes">
        {URGENCIES.map((u) => (
          <Lane key={u} urgency={u} items={shown.filter((i) => i.urgency === u)} loading={!list && !error} openKey={openKey} setOpenKey={setOpenKey} ops={ops} now={now} />
        ))}
      </div>
    </main>
  );
}
