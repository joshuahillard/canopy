import './attachments.css';
import { AlertCircle, File as FileIcon } from 'lucide-react';
import { IconButton } from './ui';
import { X, RotateCcw } from 'lucide-react';
import { chipMeta, fileTypeBadge } from './attachmentDisplay';
import type { StagedAttachment } from './attachmentTypes';

export function AttachmentCards({ items, alert, onRemove, onRetry, cursorImageWarning }: {
  items: StagedAttachment[];
  alert: string;
  onRemove: (chip: StagedAttachment) => void;
  onRetry: (chip: StagedAttachment) => void;
  cursorImageWarning?: boolean;
}) {
  if (!items.length && !alert && !cursorImageWarning) return null;
  return <div className="aw-att-cards mb-2">
    {items.length > 0 && <div className="flex flex-wrap gap-2 overflow-x-auto pb-0.5" aria-label="Attached files">
      {items.map((chip) => <Card key={chip.key} chip={chip} onRemove={onRemove} onRetry={onRetry} />)}
    </div>}
    {cursorImageWarning && <p className="mt-1.5 text-[length:var(--fs-meta)] text-text-2">Cursor may not see images.</p>}
    {alert && <p role="alert" className="mt-1.5 text-[length:var(--fs-body)] text-stale">{alert}</p>}
  </div>;
}

function Card({ chip, onRemove, onRetry }: { chip: StagedAttachment; onRemove: (c: StagedAttachment) => void; onRetry: (c: StagedAttachment) => void }) {
  const err = chip.state === 'error';
  const uploading = chip.state === 'uploading';
  const badge = fileTypeBadge(chip.name, chip.mime);
  const meta = chipMeta(chip);
  return <article className={`aw-att-card cg-glass-sm relative flex w-[var(--att-card-w)] shrink-0 flex-col overflow-hidden rounded-[var(--radius-s)] ${err ? 'aw-att-card-err' : ''}`}>
    <div className="aw-att-card-preview relative grid h-[var(--att-card-preview-h)] place-items-center overflow-hidden p-2 text-left">
      {chip.preview
        ? <img src={chip.preview} alt="" className="max-h-full max-w-full rounded-[var(--r-chip)] object-contain" />
        : chip.textPreview
          ? <pre className="max-h-full w-full overflow-hidden text-[length:var(--fs-floor)] leading-snug text-text-2 font-mono">{chip.textPreview}</pre>
          : err
            ? <AlertCircle size={28} className="text-stale" aria-hidden />
            : <FileIcon size={28} className="text-text-3" aria-hidden />}
      {uploading && <UploadBar pct={chip.progress ?? 0} />}
    </div>
    <footer className="relative border-t border-[var(--border)] px-2 py-1.5 pr-8 text-[length:var(--fs-meta)]">
      <span className={`aw-att-type mb-0.5 inline-block rounded-[var(--r-chip)] px-1 py-px text-[length:var(--fs-chip)] font-medium ${err ? 'aw-att-type-err' : uploading ? 'aw-att-type-upload' : ''}`}>{badge}</span>
      <span className="block truncate text-text" title={chip.name}>{chip.name}</span>
      <span className={`block truncate ${err ? 'text-stale' : 'text-text-3'}`}>{uploading ? `Uploading ${meta}` : meta}</span>
      <div className="absolute right-1 top-1">
        {err ? <IconButton icon={RotateCcw} label={`Retry ${chip.name}`} onClick={() => onRetry(chip)} />
          : <IconButton icon={X} label={`Remove ${chip.name}`} onClick={() => onRemove(chip)} />}
      </div>
    </footer>
  </article>;
}

function UploadBar({ pct }: { pct: number }) {
  return <div className="aw-att-progress pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-hover" aria-hidden>
    <div className="h-full bg-[var(--accent-text)]" style={{ width: `${pct}%` }} />
  </div>;
}
