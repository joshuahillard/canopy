import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight, MessageSquare } from 'lucide-react';
import { Button, PageHeader } from '../ui';
import { liveKey } from '../api';
import { addToDefaultBoard } from '../board/api';
import { chatCardText } from '../board/cardText';
import { openBoard } from '../board/route';
import { useVault } from '../vault/store';
import { KIND_LABEL, KINDS, linkItem, useBreeze, useChatPreviews, type ChatPreview, type Entry } from './api';
import { CopyAll, DeleteButton, ItemRow, KIND_ICON, meta, phaseText, RecordButton, SetupNotice, SortState, useRecorder, when, type ItemActions } from './parts';

/** Where a chat started from Breeze links back to: the recording and the item's index in it. */
export interface BreezeLink { entry: string; item: number }

export function BreezePage({ onStartChat, onOpenChat }: { onStartChat: (prompt: string, link: BreezeLink) => void; onOpenChat: (key: string) => void }) {
  const b = useBreeze();
  const vault = useVault();
  const [picked, setPicked] = useState<string | null>(null);
  const onDone = useCallback((e: Entry) => setPicked(e.id), []);
  const rec = useRecorder(b.status?.os, b.upload, onDone);
  // The Windows mic switch may change while Canopy is in the background.
  useEffect(() => { const f = () => void b.reload(true); window.addEventListener('focus', f); return () => window.removeEventListener('focus', f); }, [b.reload]);

  const s = b.status;
  const entries = s?.entries ?? [];
  const open = entries.find((e) => e.id === picked) ?? entries[0];
  const ready = !!s && s.engine.ready && s.model.ready && s.mic !== 'blocked';
  // Space records only on the page itself (not in Settings or on a control) and only when the record button would work.
  const toggle = useRef(rec.toggle);
  toggle.current = ready || rec.phase === 'recording' ? rec.toggle : () => undefined;
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      const page = document.querySelector('.bz-page');
      if (e.code !== 'Space' || e.repeat || !page || !(page.contains(t) || t.contains(page))) return;
      if (t.closest?.('input, textarea, select, button, a, summary, [role="button"], [contenteditable="true"]')) return;
      e.preventDefault();
      void toggle.current();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);
  const errors = [b.error, rec.micError].filter(Boolean);

  const actions: ItemActions | null = open ? {
    startChat: (n) => {
      const item = open.items![n];
      onStartChat(`${item.text}\n\nFrom my Breeze voice note (${when(open.at)}):\n${open.transcript}`, { entry: open.id, item: n });
    },
    openChat: (id) => onOpenChat(liveKey(id)),
    addToBoard: vault.path && vault.ok ? async (n) => {
      const item = open.items![n];
      try {
        const text = item.chat ? chatCardText(item.text, liveKey(item.chat), location.origin) : item.text;
        const { path } = await addToDefaultBoard(text, vault.defaultBoard);
        if (!(await linkItem(open.id, n, { card: path })).ok) throw new Error('The card was added but the item could not be linked to it');
        await b.reload();
      } catch (e) { b.setError(e instanceof Error ? e.message : 'Could not add the card'); }
    } : undefined,
    openCard: (path) => openBoard(path),
  } : null;

  return (
    <div className="bz-page dg-page relative flex min-h-0 min-w-0 flex-1 flex-col text-text">
      <div className="dg-field-pin !absolute inset-x-0 top-0" aria-hidden><div className="dg-field" /></div>
      <PageHeader title="Breeze" />
      <div className="bz-studio min-h-0 flex-1">
        <aside className="bz-rail glass" aria-label="Recordings">
          <div className="bz-rail-head">
            <div className="bz-recbar">
              <RecordButton phase={rec.phase} level={rec.level} disabled={!ready} onClick={() => void rec.toggle()} />
              <div className="min-w-0">
                <p className="bz-recbar-state" aria-live="polite">{phaseText(rec.phase, rec.elapsed)}</p>
                <p className="bz-recbar-hint">Space starts and stops.</p>
              </div>
              {rec.phase === 'recording' && <Meter level={rec.level} />}
            </div>
          </div>
          <ul className="bz-rail-list">
            {entries.map((e) => (
              <li key={e.id}>
                <button type="button" className={`bz-rail-row${e.id === open?.id ? ' is-active' : ''}`} aria-current={e.id === open?.id ? 'true' : undefined} onClick={() => setPicked(e.id)}>
                  <span className="bz-rail-when">{when(e.at)}</span>
                  <span className="bz-rail-line">{(e.items?.[0]?.text ?? e.transcript) || 'No speech'}</span>
                  <span className="bz-rail-kinds">{e.items === null ? 'Sorting' : `${e.items.length} items`}</span>
                </button>
              </li>
            ))}
            {s && !entries.length && <li className="bz-empty-rail">Recordings show here.</li>}
          </ul>
        </aside>
        <main className="bz-main glass">
          {s && <SetupNotice status={s} onDownload={() => void b.download()} onMicSettings={() => void b.micSettings()} />}
          {errors.length > 0 && <div className="bz-alerts">{errors.map((e) => <p key={e} role="alert" className="bz-alert">{e}</p>)}</div>}
          {rec.kept && <Kept wav={rec.kept} onRetry={rec.retry} onDiscard={rec.discard} />}
          {open && actions ? (
            <article className="bz-open">
              <header className="bz-open-head">
                <div className="min-w-0">
                  <h2 className="bz-open-title">{when(open.at)}</h2>
                  <p className="bz-meta">{meta(open)}</p>
                </div>
                <span className="flex gap-1"><CopyAll entry={open} /><DeleteButton onDelete={() => void b.remove(open.id)} /></span>
              </header>
              <SortState entry={open} onRetry={() => void b.resort(open.id)} />
              <Grouped entry={open} actions={actions} />
              <Transcript entry={open} />
              {open.items && open.items.length > 0 && <Chats entry={open} actions={actions} />}
            </article>
          ) : s && <Empty />}
        </main>
      </div>
    </div>
  );
}

/** A short rolling level trace while recording. */
function Meter({ level }: { level: number }) {
  const [trail, setTrail] = useState<number[]>(() => Array(32).fill(0));
  useEffect(() => { setTrail((t) => [...t.slice(1), level]); }, [level]);
  return <div className="bz-meter" aria-hidden>{trail.map((v, i) => <span key={i} style={{ transform: `scaleY(${Math.max(0.08, v)})` }} />)}</div>;
}

function Grouped({ entry, actions }: { entry: Entry; actions: ItemActions }) {
  const items = (entry.items ?? []).map((item, n) => ({ item, n }));
  return (
    <div className="bz-groups">
      {KINDS.filter((k) => items.some(({ item }) => item.kind === k)).map((k) => {
        const Icon = KIND_ICON[k];
        const list = items.filter(({ item }) => item.kind === k);
        return (
          <section key={k} className={`bz-group bz-kind-${k}`}>
            <h3 className="bz-group-title"><Icon size={16} /> {KIND_LABEL[k]}s <span className="bz-count">{list.length}</span></h3>
            <ul className="bz-items">{list.map(({ item, n }) => <ItemRow key={n} item={item} n={n} actions={actions} />)}</ul>
          </section>
        );
      })}
    </div>
  );
}

function Transcript({ entry }: { entry: Entry }) {
  return (
    <details className="bz-transcript">
      <summary><ChevronRight size={14} className="bz-chev" /> Transcript</summary>
      <p>{entry.transcript || 'No speech was heard.'}</p>
    </details>
  );
}

const STATE: Record<string, [string, string]> = { running: ['Working', 'is-working'], starting: ['Starting', 'is-working'], waiting: ['Needs you', 'is-waiting'] };

/** The chats started from this recording's items, with their latest messages. */
function Chats({ entry, actions }: { entry: Entry; actions: ItemActions }) {
  const linked = (entry.items ?? []).filter((i) => i.chat);
  const previews = useChatPreviews(linked.map((i) => i.chat!));
  const byId = new Map(previews.map((c) => [c.id, c]));
  return (
    <section className="bz-chats" aria-label="Chats from this recording">
      <h3 className="bz-chats-title"><MessageSquare size={16} /> Chats</h3>
      {linked.length === 0
        ? <p className="bz-chats-hint">Start a chat from any item with its chat button. Its latest messages show here.</p>
        : <div className="bz-chat-list">{linked.map((i) => <ChatCard key={i.chat} text={i.text} preview={byId.get(i.chat!)} onOpen={() => actions.openChat(i.chat!)} />)}</div>}
    </section>
  );
}

function ChatCard({ text, preview, onOpen }: { text: string; preview?: ChatPreview; onOpen: () => void }) {
  const [label, cls] = STATE[preview?.status ?? ''] ?? [preview?.missing ? 'Deleted' : 'Idle', ''];
  return (
    <article className="bz-chat">
      <header className="bz-chat-head">
        <p className="bz-chat-name" title={preview?.title ?? text}>{preview?.title || text}</p>
        <span className={`bz-chat-state ${cls}`}>{label}</span>
        {!preview?.missing && <Button variant="ghost" onClick={onOpen}>Open</Button>}
      </header>
      {preview?.messages?.length ? (
        <ul className="bz-msgs">
          {preview.messages.map((m) => <li key={m.ts + m.role} className="bz-msg"><span className="bz-msg-who">{m.role === 'you' ? 'You' : 'Agent'}</span><span className="bz-msg-text">{m.text}</span></li>)}
        </ul>
      ) : <p className="bz-chats-hint">{preview?.missing ? 'This chat was deleted.' : 'No messages yet.'}</p>}
    </article>
  );
}

/** A recording the server did not take: send it again, save it, or let it go. */
function Kept({ wav, onRetry, onDiscard }: { wav: Blob; onRetry: () => void; onDiscard: () => void }) {
  const [url, setUrl] = useState('');
  useEffect(() => { const u = URL.createObjectURL(wav); setUrl(u); return () => URL.revokeObjectURL(u); }, [wav]);
  return (
    <div className="bz-kept cg-glass-sm" role="status">
      <p className="bz-kept-text">Breeze kept that recording.</p>
      <Button variant="primary" onClick={onRetry}>Try again</Button>
      <a className="nk-btn nk-btn-default" href={url} download={`breeze-${new Date().toISOString().slice(0, 16).replace(':', '')}.wav`}>Save the audio</a>
      <Button variant="ghost" onClick={onDiscard}>Discard</Button>
    </div>
  );
}

function Empty() {
  return (
    <div className="bz-empty">
      <p className="bz-empty-title">Nothing recorded yet</p>
      <p className="bz-empty-body">Press the mic or Space and talk through what is on your mind. Stop when you are done. The text and the sorted items show here.</p>
    </div>
  );
}
