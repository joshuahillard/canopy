import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { Check, ChevronLeft, ExternalLink, Layers, PencilLine, RotateCw, Wrench } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { safeHref } from '../safeHref';
import { ago } from '../sidebarRows';
import { Button, Menu, PageHeader, Panel } from '../ui';
import { leafIn, leafStagger, useReducedMotionLive } from '../ui/motion';
import { useViewportWidth, BP_PHONE } from '../layout';
import { setNotifyState } from './api';
import { SNOOZE_ENTRIES, snoozeUntil, SourceMark, sourceName } from './sources';
import type { useNotifications } from './api';
import { needsYou } from './attentionModel';
import { URGENCIES } from './types';
import type { NotifyAction, NotifyItem, Urgency } from './types';

export type Notify = ReturnType<typeof useNotifications>;

const GROUP: Record<Urgency, string> = { now: 'Now', today: 'Today', fyi: 'FYI' };
const ACTION_ICONS: Partial<Record<NotifyAction['id'], LucideIcon>> = { open: ExternalLink, done: Check, rerun: RotateCw, fix: Wrench, draft: PencilLine };

const toast = (text: string) => window.dispatchEvent(new CustomEvent('canopy:toast', { detail: text }));

const timeOf = (iso: string) => ago(Date.parse(iso) || Date.now(), Date.now());

function Detail({ item, act }: { item: NotifyItem; act: (item: NotifyItem, a: NotifyAction) => void }) {
  return (
    <article aria-label={item.title} data-notif-detail className="h-full overflow-y-auto p-6">
      <h2 className="text-[length:var(--fs-page)] font-semibold text-[var(--text)]">{item.title}</h2>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {item.sources.map((s) => <span key={s} className="nf-chip"><SourceMark source={s} size={14} />{sourceName(s)}</span>)}
        <span className="text-[length:var(--fs-meta)] text-[var(--text-2)]">{timeOf(item.createdAt)}{item.count > 1 ? ` · ${item.count} events` : ''}</span>
      </div>
      {item.body && <p className="mt-4 whitespace-pre-wrap text-[length:var(--fs-body)] text-[var(--text)]">{item.body}</p>}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        {item.actions.map((a, i) => a.id === 'snooze'
          ? <Menu key={a.id} label="Snooze" trigger={<span>{a.label}</span>} entries={SNOOZE_ENTRIES} onSelect={(v) => act(item, { id: 'snooze', label: v })} />
          : <Button key={a.id} variant={i === 0 ? 'primary' : 'default'} icon={ACTION_ICONS[a.id]} onClick={() => act(item, a)}>
            {a.approval && !/draft/i.test(a.label) ? `${a.label} (draft)` : a.label}
          </Button>)}
      </div>
      {item.actions.some((a) => a.approval) && <p className="nf-note mt-3">Needs your approval. Nothing is sent until you approve the draft.</p>}
    </article>
  );
}

function Row({ item, read, active, glow, calm, onSelect }: { item: NotifyItem; read: boolean; active: boolean; glow: boolean; calm: boolean; onSelect: () => void }) {
  return (
    <motion.div variants={leafIn}>
      <button type="button" data-notif-row data-urgency={item.urgency} data-read={read} data-glow={glow ? '' : undefined} data-calm={glow && calm ? '' : undefined}
        aria-current={active ? 'true' : undefined} className="nf-row" onClick={onSelect}>
        <span className="nf-bar" aria-hidden />
        <span className="nf-mark"><SourceMark source={item.source} /></span>
        <span className="nf-main">
          <span className="nf-title">{item.title}</span>
          {item.body && <span className="nf-body">{item.body}</span>}
          {item.sources.length > 1 && <span className="nf-merged"><Layers size={12} aria-hidden />Also in {item.sources.filter((s) => s !== item.source).map(sourceName).join(', ')}</span>}
        </span>
        <span className="nf-meta">{timeOf(item.createdAt)}{!read && <span className="aw-unread-dot" role="img" aria-label="Unread" />}</span>
      </button>
    </motion.div>
  );
}

export function AttentionTab({ source, notify }: { source: ReactNode; notify: Notify }) {
  const { list, error, reload } = notify;
  const reduced = useReducedMotionLive();
  const phone = useViewportWidth() < BP_PHONE;
  const [selected, setSelected] = useState('');
  const [readKeys, setReadKeys] = useState<string[]>([]);
  const [gone, setGone] = useState<string[]>([]);
  const [fyi, setFyi] = useState(false);

  const fyiItems = useMemo(() => (list?.items ?? []).filter((i) => i.urgency === 'fyi' && !gone.includes(i.dedupeKey)), [list, gone]);
  const items = useMemo(() => [...needsYou(list?.items ?? [], gone), ...(fyi ? fyiItems : [])], [list, gone, fyi, fyiItems]);
  const groups = useMemo(() => URGENCIES.map((u) => ({ u, rows: items.filter((i) => i.urgency === u) })).filter((g) => g.rows.length), [items]);
  const flat = groups.flatMap((g) => g.rows);
  const current = flat.find((i) => i.dedupeKey === selected) ?? (phone ? undefined : flat[0]);
  const isRead = (i: NotifyItem) => i.read || readKeys.includes(i.dedupeKey);

  const send = (key: string, op: Parameters<typeof setNotifyState>[1], until?: string) =>
    setNotifyState(key, op, until).then(reload, (e: Error) => toast(e.message || 'That did not save.'));

  const select = (i: NotifyItem) => {
    setSelected(i.dedupeKey);
    if (!isRead(i)) { setReadKeys((k) => [...k, i.dedupeKey]); void send(i.dedupeKey, 'read'); }
  };

  const act = (item: NotifyItem, a: NotifyAction) => {
    if (a.id === 'open') {
      const href = safeHref(item.link);
      if (href) window.open(href, '_blank', 'noopener,noreferrer'); else toast('This item has no link to open.');
    } else if (a.id === 'done') { setGone((g) => [...g, item.dedupeKey]); void send(item.dedupeKey, 'done'); }
    else if (a.id === 'snooze') {
      const until = snoozeUntil(a.label);
      if (until) { setGone((g) => [...g, item.dedupeKey]); void send(item.dedupeKey, 'snooze', until); }
    } else toast(a.id === 'draft' ? 'Drafts open here soon. Nothing was sent.' : `${a.label} is not wired up yet.`);
  };

  let body: ReactNode;
  if (error && !list) body = <p role="alert" className="p-3 text-[var(--text-2)]">{error}</p>;
  else if (!list) body = <p role="status" className="p-3 text-[var(--text-2)]">Loading</p>;
  else body = (
    <motion.div variants={leafStagger} initial={reduced ? false : 'hidden'} animate="shown">
      {!flat.length && <p className="p-3 text-[var(--text-2)]">Nothing needs you right now.</p>}
      {groups.map(({ u, rows }) => (
        <section key={u} aria-label={GROUP[u]}>
          <h3 className="nf-group">{GROUP[u]}<span className="nf-group-count">{rows.length}</span></h3>
          {rows.map((i) => <Row key={i.dedupeKey} item={i} read={isRead(i)} active={current?.dedupeKey === i.dedupeKey} glow={i.urgency === 'now' && !isRead(i)} calm={reduced} onSelect={() => select(i)} />)}
        </section>
      ))}
      {fyiItems.length > 0 && <div className="p-2"><Button variant="ghost" onClick={() => setFyi(!fyi)}>{fyi ? 'Hide FYI' : `Show FYI (${fyiItems.length})`}</Button></div>}
    </motion.div>
  );

  return (
    <main id="main" tabIndex={-1} aria-label="Inbox" className="relative isolate flex h-full flex-col p-[var(--space-6)]">
      <div className="dg-field-pin !absolute !-z-10 inset-x-0 top-0" aria-hidden><div className="dg-field" /></div>
      <PageHeader title="Inbox" />
      <div className="ib-split flex min-h-0 flex-1 gap-4" data-reading={current && (!phone || selected) ? '' : undefined}>
        <Panel glass padded={false} className="ib-list flex w-96 shrink-0 flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 p-3">{source}</div>
          <div aria-label="Attention items" className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">{body}</div>
        </Panel>
        <Panel glass padded={false} className="ib-read min-w-0 flex-1">
          <button type="button" className="ib-back pv-ghost" onClick={() => setSelected('')}><ChevronLeft size={16} aria-hidden />Inbox</button>
          {current ? <Detail key={current.dedupeKey} item={current} act={act} /> : <div className="grid h-full place-items-center text-[var(--text-2)]">Pick an item to read it.</div>}
        </Panel>
      </div>
    </main>
  );
}
