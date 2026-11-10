import { useEscape } from './useEscape';
import { useEffect, useRef, useState, type DragEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { Archive, ArrowLeft, ArrowRight, CheckCircle2, ChevronsLeft, Circle, CircleCheck, CirclePause, CirclePlay, MessageSquarePlus, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '../ui/buttons';
import type { State } from '../shared';
import type { VaultConfig } from '../vault/store';
import type { BoardList } from './api';
import { ActionMenu } from './ActionMenu';
import { Card } from './Card';
import { ChatPicker } from './ChatPicker';
import type { BoardCfg, Color, ShownKey } from './boardCfg';

/** Status icon for a column, picked from its title; a complete list always shows the check. */
const listIcon = (title: string, complete: boolean) =>
  complete || /(done|shipped|complete|closed)/i.test(title) ? CircleCheck
    : /(wait|waiting|blocked|review|hold)/i.test(title) ? CirclePause
      : /(doing|progress|active|working|now)/i.test(title) ? CirclePlay : Circle;

export interface DropTarget { listId: string; index: number }

export interface ColumnProps {
  list: BoardList;
  listIndex: number;
  listCount: number;
  visible: Set<string>;
  state: State;
  vault: VaultConfig;
  grabbedId: string | null;
  openId: string | null;
  editingId: string | null;
  dropAt: DropTarget | null;
  columnDropBefore: boolean;
  columnDropAfter: boolean;
  onOpenChat: (key: string) => void;
  onTagClick: (tag: string) => void;
  onRename: (title: string) => void;
  onToggleComplete: () => void;
  onDelete: () => void;
  onMoveList: (dir: -1 | 1) => void;
  moveTargets: { id: string; title: string }[];
  onMoveCard: (cardId: string, listId: string) => void;
  onAddCard: (text: string) => void;
  /** Bumped by the board's C key to open the add field in this list. */
  addSignal: number;
  onEditStart: (cardId: string) => void;
  onEditEnd: (cardId: string, text: string | null) => void;
  onToggleCard: (cardId: string) => void;
  onDeleteCard: (cardId: string) => void;
  onOpenCard: (cardId: string) => void;
  onArchiveCard: (cardId: string) => void;
  onArchiveDone: () => void;
  onCardKeyDown: (cardId: string, e: ReactKeyboardEvent<HTMLDivElement>) => void;
  onCardDragStart: (cardId: string, e: DragEvent) => void;
  onDragEnd: () => void;
  onDragOverCards: (listId: string, e: DragEvent, cardsEl: HTMLDivElement) => void;
  onDrop: (e: DragEvent) => void;
  onColumnDragStart: (e: DragEvent) => void;
  onColumnDragOver: (e: DragEvent, el: HTMLElement) => void;
  onBusy: (busy: boolean) => void;
  cfg: BoardCfg;
  shown: ShownKey[];
  today: string;
  selectedIds: Set<string>;
  onSelectToggle: (cardId: string) => void;
  points: number;
  wipLimit: number | null;
  color: Color | null;
  collapsed: boolean;
  onCollapse: (collapsed: boolean) => void;
  /** Grouped column: list.id is the view column key, so no list-level edits or column drag. */
  virtual: boolean;
}

export function Column(p: ColumnProps) {
  const { list, visible, grabbedId, editingId, dropAt } = p;
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [adding, setAdding] = useState(false);
  const [picking, setPicking] = useState(false);
  const [draft, setDraft] = useState('');
  const cardsEl = useRef<HTMLDivElement>(null);
  const colEl = useRef<HTMLElement>(null);
  const addEl = useRef<HTMLTextAreaElement>(null);
  const nameEl = useRef<HTMLInputElement>(null);
  const cancelled = useRef(false);

  const busy = renaming || confirming || adding || picking;
  useEffect(() => { p.onBusy(busy); }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => p.onBusy(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  // Only a new press opens the field; a column that remounts (view change, collapse) ignores the press it was born with.
  const seenSignal = useRef(p.addSignal);
  useEffect(() => {
    if (p.addSignal !== seenSignal.current && p.addSignal && !confirming && !renaming) { setPicking(false); setAdding(true); addEl.current?.focus(); }
    seenSignal.current = p.addSignal;
  }, [p.addSignal]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Where focus was when the add field opened, so Escape can hand it back. */
  const returnTo = useRef<HTMLElement | null>(null);
  useEffect(() => { if (adding) { returnTo.current = document.activeElement as HTMLElement | null; cancelled.current = false; addEl.current?.focus(); } }, [adding]);
  useEffect(() => { if (renaming) { cancelled.current = false; nameEl.current?.focus(); nameEl.current?.select(); } }, [renaming]);

  useEscape(nameEl, renaming, () => { cancelled.current = true; setRenaming(false); });
  useEscape(addEl, adding, () => {
    cancelled.current = true; setDraft(''); setAdding(false);
    const back = returnTo.current;
    window.setTimeout(() => (back?.isConnected ? back : colEl.current?.querySelector<HTMLElement>('.bd-col-add'))?.focus());
  });

  const visibleCards = list.cards.filter((c) => visible.has(c.id));
  const hidden = list.cards.length - visibleCards.length;

  const commitAdd = () => {
    const t = draft.trim();
    if (t) p.onAddCard(t);
    setDraft('');
    if (!t) setAdding(false);
  };

  const wipState = p.wipLimit ? (list.cards.length > p.wipLimit ? 'over' : list.cards.length === p.wipLimit ? 'at' : null) : null;
  const colClass = `bd-col ${p.color ? `bd-c-${p.color}` : ''} ${p.virtual ? 'is-virtual' : ''}`;

  let header: ReactNode;
  if (confirming) {
    header = (
      <div className="bd-col-confirm">
        <span>Delete "{list.title}" and {list.cards.length} card{list.cards.length === 1 ? '' : 's'}?</span>
        <div className="flex gap-1">
          <Button className="nk-btn-danger" onClick={() => { setConfirming(false); p.onDelete(); }}>Delete</Button>
          <Button variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
        </div>
      </div>
    );
  } else if (renaming) {
    header = (
      <input ref={nameEl} className="bd-col-rename" defaultValue={list.title} aria-label="List name"
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); const v = e.currentTarget.value.trim(); if (v) p.onRename(v); cancelled.current = true; setRenaming(false); }
        }}
        onBlur={(e) => { if (cancelled.current) return; const v = e.currentTarget.value.trim(); if (v && v !== list.title) p.onRename(v); setRenaming(false); }} />
    );
  } else {
    header = <>
      <button type="button" className="bd-col-title" title={p.virtual ? list.title : `${list.title} (double-click to rename, drag to reorder)`} onDoubleClick={() => { if (!p.virtual) setRenaming(true); }}
        draggable={!p.virtual} onDragStart={p.virtual ? undefined : p.onColumnDragStart} onDragEnd={p.onDragEnd}>
        <span className="bd-col-ico" aria-hidden>{(() => { const Icon = listIcon(list.title, list.complete); return <Icon size={14} />; })()}</span>
        {list.complete && <span className="sr-only">Complete list</span>}
        <span className="bd-col-name">{list.title}</span>
        <span className={`bd-col-count ${wipState ? `is-${wipState}` : ''}`} aria-label={`${visibleCards.length} cards${p.wipLimit ? `, limit ${p.wipLimit}` : ''}${wipState === 'over' ? ', over the limit' : wipState === 'at' ? ', at the limit' : ''}`}>{hidden ? `${visibleCards.length}/${list.cards.length}` : list.cards.length}{p.wipLimit ? `/${p.wipLimit}` : ''}</span>
        {p.points > 0 && <span className="bd-col-points" title={`${p.points} points`} aria-label={`${p.points} points`}>{p.points} pt</span>}
      </button>
      <div className="bd-col-tools">
        <ActionMenu label={`List actions for ${list.title}`} trigger={<MoreHorizontal size={14} aria-hidden />} entries={[
          ...(p.virtual ? [] : [
            { label: 'Add card', icon: Plus, hint: 'C', onSelect: () => setAdding(true) },
            { label: 'Add from chat', icon: MessageSquarePlus, onSelect: () => setPicking(true) },
            { label: 'Rename', icon: Pencil, onSelect: () => setRenaming(true) },
            ...(p.listIndex > 0 ? [{ label: 'Move left', icon: ArrowLeft, onSelect: () => p.onMoveList(-1) }] : []),
            ...(p.listIndex < p.listCount - 1 ? [{ label: 'Move right', icon: ArrowRight, onSelect: () => p.onMoveList(1) }] : []),
            { label: list.complete ? 'Unmark complete list' : 'Mark as complete list', icon: CheckCircle2, onSelect: p.onToggleComplete },
          ]),
          { label: 'Collapse', icon: ChevronsLeft, onSelect: () => p.onCollapse(true) },
          ...(!p.virtual && list.cards.some((c) => c.checked) ? [{ label: 'Archive done cards', icon: Archive, divider: true, onSelect: p.onArchiveDone }] : []),
          ...(p.virtual ? [] : [{ label: 'Delete list', icon: Trash2, danger: true, divider: !(list.cards.some((c) => c.checked)), onSelect: () => (list.cards.length ? setConfirming(true) : p.onDelete()) }]),
        ]} />
      </div>
    </>;
  }

  const indicator = (i: number) => dropAt && dropAt.listId === list.id && dropAt.index === i ? <div key={`ind${i}`} className="bd-drop-line" aria-hidden /> : null;

  if (p.collapsed) {
    return (
      <section ref={colEl} className={`${colClass} is-collapsed`} aria-label={`${list.title}, ${list.cards.length} cards${p.wipLimit ? `, limit ${p.wipLimit}` : ''}, collapsed`} data-list-id={list.id}
        onDragOver={(e) => { if (colEl.current) p.onColumnDragOver(e, colEl.current); }} onDrop={p.onDrop}>
        <button type="button" className="bd-col-strip" aria-expanded={false} aria-label={`Expand ${list.title}, ${list.cards.length} cards${p.wipLimit ? `, limit ${p.wipLimit}` : ''}${wipState === 'over' ? ', over the limit' : wipState === 'at' ? ', at the limit' : ''}`} title={`Expand ${list.title}`} onClick={() => p.onCollapse(false)}>
          <span className="bd-col-bar" aria-hidden />
          <span className={`bd-col-strip-count ${wipState ? `is-${wipState}` : ''}`}>{list.cards.length}{p.wipLimit ? `/${p.wipLimit}` : ''}</span>
          <span className="bd-col-strip-title">{list.title}</span>
        </button>
      </section>
    );
  }

  return (
    <section ref={colEl} className={`${colClass} ${p.columnDropBefore ? 'drop-before' : ''} ${p.columnDropAfter ? 'drop-after' : ''}`}
      aria-label={`${list.title}, ${list.cards.length} cards`} data-list-id={list.id}
      onDragOver={(e) => { if (colEl.current) p.onColumnDragOver(e, colEl.current); }}
      onDrop={p.onDrop}>
      <span className="bd-col-bar" aria-hidden />
      <header className="bd-col-head">{header}</header>
      <div ref={cardsEl} className="bd-cards"
        onDragOver={(e) => { if (cardsEl.current) p.onDragOverCards(list.id, e, cardsEl.current); }}>
        <div className="bd-list" role="list" aria-label={list.title}>
        {visibleCards.map((c, i) => <div key={c.id} className="bd-slot">
          {indicator(list.cards.indexOf(c))}
          <Card card={c} state={p.state} vault={p.vault} listTitle={list.title}
            position={`${list.title}, ${i + 1} of ${visibleCards.length}`}
            grabbed={grabbedId === c.id} open={p.openId === c.id} editing={editingId === c.id}
            onOpenChat={p.onOpenChat} onTagClick={p.onTagClick}
            onEditStart={() => p.onEditStart(c.id)} onEditEnd={(t) => p.onEditEnd(c.id, t)}
            moves={p.moveTargets.map((t) => ({ title: t.title, onMove: () => p.onMoveCard(c.id, t.id) }))}
            onToggle={() => p.onToggleCard(c.id)} onDelete={() => p.onDeleteCard(c.id)}
            onOpen={() => p.onOpenCard(c.id)} onArchive={() => p.onArchiveCard(c.id)}
            onKeyDown={(e) => p.onCardKeyDown(c.id, e)}
            onDragStart={(e) => p.onCardDragStart(c.id, e)} onDragEnd={p.onDragEnd}
            cfg={p.cfg} shown={p.shown} today={p.today} selected={p.selectedIds.has(c.id)} onSelectToggle={() => p.onSelectToggle(c.id)} />
        </div>)}
        {indicator(list.cards.length)}
        </div>
        {visibleCards.length === 0 && !adding && <div className="bd-col-empty">{hidden ? `${hidden} hidden by filters` : 'No cards'}</div>}
        {adding && (
          <div className="bd-card is-editing">
            <textarea ref={addEl} className="bd-card-input" value={draft} rows={1} placeholder="Card text, Enter to add" aria-label="New card text"
              onChange={(e) => { setDraft(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${e.target.scrollHeight}px`; }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitAdd(); }
              }}
              onBlur={() => { if (cancelled.current) return; commitAdd(); setAdding(false); }} />
          </div>
        )}
      </div>
      {!p.virtual && <footer className="bd-col-foot">
        <button type="button" className="bd-col-add" onClick={() => setAdding(true)}><span className="bd-col-ico" aria-hidden><Plus size={14} /></span>Add card</button>
        <button type="button" className="bd-col-add" onClick={() => setPicking(true)} aria-haspopup="dialog" aria-expanded={picking} aria-label="From chat" title="From chat"><span className="bd-col-ico" aria-hidden><MessageSquarePlus size={14} /></span><span className="bd-col-add-t">From chat</span></button>
      </footer>}
      {picking && <ChatPicker state={p.state} onPick={(t) => { p.onAddCard(t); setPicking(false); }} onClose={() => setPicking(false)} />}
    </section>
  );
}
