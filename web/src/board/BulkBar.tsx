import { Archive, Check, X } from 'lucide-react';
import { Menu, type MenuEntry } from '../ui/Menu';
import type { BoardCfg } from './boardCfg';
import type { FieldKey } from './fields';

export interface BulkPatch { fields: Partial<Record<FieldKey, string | null>>; due?: string | null; listId?: string; tag?: string }
const CLEAR = '__clear';

/** Floating bar over the board while cards are selected. Each choice applies to every selected card in one save. */
export function BulkBar({ count, cfg, values, lists, tags, onApply, onArchive, onClear }: {
  count: number; cfg: BoardCfg; tags: string[]; onArchive: () => void;
  values: Record<'owner' | 'client' | 'type' | 'priority' | 'health', string[]>;
  lists: { id: string; title: string }[];
  onApply: (patch: BulkPatch) => void; onClear: () => void;
}) {
  void cfg;
  const field = (key: 'owner' | 'priority' | 'health' | 'type', label: string) => {
    const entries: MenuEntry[] = [...values[key].map((v) => ({ value: v, label: v })), { value: CLEAR, label: `No ${label.toLowerCase()}` }];
    return <Menu label={`Set ${label.toLowerCase()} on selected cards`} trigger={<span>{label}</span>} entries={entries} width={200} className="tb-bulk-menu"
      onSelect={(v) => onApply({ fields: { [key]: v === CLEAR ? null : v } })} />;
  };
  return (
    <div className="tb-bulk glass" role="region" aria-label="Bulk edit">
      <span className="tb-bulk-count"><span className="tb-ico"><Check size={14} aria-hidden /></span>{count} selected</span>
      {field('owner', 'Owner')}
      {field('priority', 'Priority')}
      {field('health', 'Health')}
      {field('type', 'Type')}
      <Menu label="Add label to selected cards" trigger={<span>Label</span>} entries={tags.map((t) => ({ value: t, label: `#${t}` }))} width={200} className="tb-bulk-menu"
        onSelect={(v) => onApply({ fields: {}, tag: v })} />
      <label className="tb-bulk-due"><span>Due</span>
        <input type="date" aria-label="Set due date on selected cards" onChange={(e) => { if (e.target.value) onApply({ fields: {}, due: e.target.value }); }} />
      </label>
      <Menu label="Move selected cards to column" trigger={<span>Move to</span>} entries={lists.map((l) => ({ value: l.id, label: l.title }))} width={220} className="tb-bulk-menu"
        onSelect={(v) => onApply({ fields: {}, listId: v })} />
      <button type="button" className="tb-chip" aria-label="Archive selected cards" onClick={onArchive}><span className="tb-ico"><Archive size={14} aria-hidden /></span>Archive</button>
      <button type="button" className="tb-chip" aria-label="Clear selection" title="Clear selection (Esc)" onClick={onClear}><span className="tb-ico"><X size={14} aria-hidden /></span>Clear</button>
    </div>
  );
}
