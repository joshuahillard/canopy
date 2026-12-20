import { useEffect, useId, useRef, useState } from 'react';
import { Archive, Check, RotateCcw, X } from 'lucide-react';
import { Button } from '../ui/buttons';
import { Menu } from '../ui/Menu';
import { GlassOverlay } from '../ui/GlassOverlay';
import type { ArchivedCard } from './archive';
import { cardLabel } from './cardText';

export interface ArchivePanelProps {
  cards: ArchivedCard[];
  lists: { id: string; title: string }[];
  onRestore: (index: number, listId: string) => void;
  onClose: () => void;
}

/** Archived cards of the open board, each with a restore action that asks for the target list. */
export function ArchivePanel(p: ArchivePanelProps) {
  const id = useId();
  const [target, setTarget] = useState(p.lists[0]?.id ?? '');
  // GlassOverlay records the Archived button as the focus to restore on close; move focus into the dialog now.
  const closeBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => { closeBtn.current?.focus(); }, []);
  const listId = p.lists.some((l) => l.id === target) ? target : p.lists[0]?.id ?? '';
  return (
    <GlassOverlay open onClose={p.onClose} labelledBy={`${id}-h`} className="bd-archive">
      <header className="bd-detail-head">
        <h2 id={`${id}-h`} className="bd-detail-h">Archived cards ({p.cards.length})</h2>
        <button ref={closeBtn} type="button" className="nk-icon-btn" aria-label="Close archive" onClick={p.onClose}><X size={16} aria-hidden /></button>
      </header>
      {p.cards.length === 0 ? (
        <div className="bd-archive-empty">
          <Archive size={22} aria-hidden />
          <p>Nothing archived yet.</p>
          <p className="bd-archive-hint">Open a card and press Archive, or pick Archive done cards from a list menu.</p>
        </div>
      ) : <>
        <div className="bd-archive-target st-row">
          <span className="bd-detail-label">Restore to</span>
          <Menu label="Restore to list" trigger={<span className="truncate">{p.lists.find((l) => l.id === listId)?.title}</span>} entries={p.lists.map((l) => ({ value: l.id, label: l.title }))}
            value={listId} onSelect={setTarget} width={240} className="bd-pick" />
        </div>
        <ul className="bd-archive-list" aria-label="Archived cards" tabIndex={0}>
          {p.cards.map((c) => {
            const t = cardLabel(c.text) || 'Untitled card';
            return (
              <li key={c.index} className="bd-archive-row st-row">
                <span className={`bd-check ${c.checked ? 'is-on' : ''}`} aria-hidden><Check size={10} strokeWidth={3} /></span>
                <span className={`bd-archive-title ${c.checked ? 'is-done' : ''}`} title={c.text}>{t}</span>
                <Button variant="ghost" icon={RotateCcw} aria-label={`Restore ${t}`} disabled={!listId} onClick={() => p.onRestore(c.index, listId)}>Restore</Button>
              </li>
            );
          })}
        </ul>
      </>}
    </GlassOverlay>
  );
}
