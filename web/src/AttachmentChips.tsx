import './attachments.css';
import { File as FileIcon, Image as ImageIcon } from 'lucide-react';
import { IconButton } from './ui';
import { X, RotateCcw } from 'lucide-react';
import { chipMeta } from './attachmentDisplay';
import type { StagedAttachment } from './attachmentTypes';

export function AttachmentChips({ items, alert, onRemove, onRetry, cursorImageWarning }: {
  items: StagedAttachment[];
  alert: string;
  onRemove: (chip: StagedAttachment) => void;
  onRetry: (chip: StagedAttachment) => void;
  cursorImageWarning?: boolean;
}) {
  if (!items.length && !alert && !cursorImageWarning) return null;
  return <div className="aw-att-chips mb-2">
    {items.length > 0 && <div className="flex flex-wrap gap-2" aria-label="Attached files">
      {items.map((chip) => <Chip key={chip.key} chip={chip} onRemove={onRemove} onRetry={onRetry} />)}
    </div>}
    {cursorImageWarning && <p className="mt-1.5 text-[length:var(--fs-meta)] text-text-2">Cursor may not see images.</p>}
    {alert && <p role="alert" className="mt-1.5 text-[length:var(--fs-body)] text-stale">{alert}</p>}
  </div>;
}

function Chip({ chip, onRemove, onRetry }: { chip: StagedAttachment; onRemove: (c: StagedAttachment) => void; onRetry: (c: StagedAttachment) => void }) {
  const err = chip.state === 'error';
  const meta = chipMeta(chip);
  return <div className={`aw-att-chip cg-glass-sm flex h-[var(--att-chip-h)] min-w-0 max-w-full items-center gap-2 rounded-[var(--radius-s)] px-2 text-[length:var(--fs-meta)] ${err ? 'aw-att-chip-err' : ''}`}>
    <span className="grid size-6 shrink-0 place-items-center overflow-hidden rounded-[var(--r-chip)] bg-hover" aria-hidden>
      {chip.preview ? <img src={chip.preview} alt="" className="size-full object-cover" />
        : chip.kind === 'image' ? <ImageIcon size={14} className="text-text-2" />
          : <FileIcon size={14} className="text-text-2" />}
    </span>
  <span className="min-w-0 flex-1 truncate">
      <span className="text-text" title={chip.name}>{chip.name}</span>
      <span className={`ml-1.5 ${err ? 'text-stale' : 'text-text-3'}`}>{meta}</span>
    </span>
    {err ? <IconButton icon={RotateCcw} label={`Retry ${chip.name}`} onClick={() => onRetry(chip)} />
      : <IconButton icon={X} label={`Remove ${chip.name}`} onClick={() => onRemove(chip)} />}
  </div>;
}
