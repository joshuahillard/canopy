import { useState } from 'react';
import { File as FileIcon } from 'lucide-react';
import { GlassOverlay } from './ui';
import { attachmentDownloadUrl, type AttachmentMeta } from './api';
import { formatBytes } from './attachmentTypes';

export function UserAttachments({ sessionId, attachments }: { sessionId: string; attachments: AttachmentMeta[] }) {
  const [lightbox, setLightbox] = useState<AttachmentMeta | null>(null);
  if (!attachments.length) return null;
  return <>
    <div className="aw-att-strip mt-2 flex flex-wrap gap-2" aria-label="Attachments">
      {attachments.map((a) => <AttChip key={a.id} meta={a} sessionId={sessionId} onImage={() => a.kind === 'image' && setLightbox(a)} />)}
    </div>
    <GlassOverlay open={!!lightbox} onClose={() => setLightbox(null)} labelledBy="att-lightbox-title" className="max-w-[min(92vw,720px)] p-3">
      {lightbox && <>
        <h2 id="att-lightbox-title" className="sr-only">{lightbox.name}</h2>
        <img src={attachmentDownloadUrl(sessionId, lightbox.id)} alt={lightbox.name} className="mx-auto max-h-[70vh] max-w-full rounded-[var(--radius-s)]" />
        <p className="mt-2 text-center text-[length:var(--fs-meta)] text-text-2">{lightbox.name}</p>
      </>}
    </GlassOverlay>
  </>;
}

function AttChip({ meta, sessionId, onImage }: { meta: AttachmentMeta; sessionId: string; onImage: () => void }) {
  const [bad, setBad] = useState(false);
  const url = attachmentDownloadUrl(sessionId, meta.id);
  if (meta.kind === 'image' && !bad) {
    return <figure className="m-0 flex max-w-[240px] flex-col gap-1">
      <button type="button" onClick={onImage} className="aw-att-thumb cg-glass-sm overflow-hidden rounded-[var(--radius-s)] border border-[var(--border)] p-0" title={meta.name}>
        <img src={url} alt={meta.name} className="block h-24 w-auto max-w-[240px] object-cover" onError={() => setBad(true)} />
      </button>
      <figcaption className="truncate text-[length:var(--fs-meta)] text-text">{meta.name}</figcaption>
    </figure>;
  }
  return <a href={bad ? undefined : url} download={meta.name} className={`aw-att-file cg-glass-sm inline-flex max-w-[min(100%,240px)] items-center gap-2 rounded-[var(--radius-s)] border border-[var(--border)] px-2 py-1.5 text-[length:var(--fs-meta)] ${bad ? 'opacity-70' : ''}`} title={meta.name}>
    {meta.kind === 'image' && bad ? <span className="text-text-3">Image</span> : <FileIcon size={14} className="shrink-0 text-text-2" aria-hidden />}
    <span className="min-w-0">
      <span className="block truncate text-text">{bad ? 'File no longer available' : meta.name}</span>
      {!bad && <span className="block text-text-3">{formatBytes(meta.size)}</span>}
    </span>
  </a>;
}
