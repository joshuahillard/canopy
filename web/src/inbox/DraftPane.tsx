import { useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { dropLinearDraft, editLinearDraft, postLinearDraft } from '../connectors/api';
import type { InboxItem } from '../connectors/inboxModel';
import { safeHref } from '../safeHref';
import { Button } from '../ui';

/** A drafted Linear comment. Nothing posts until Approve and post is clicked. */
export function DraftPane({ item, onChanged, onPosted }: { item: InboxItem; onChanged: () => void; onPosted: (url: string) => void }) {
  const [text, setText] = useState(item.body ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const run = async (fn: () => Promise<void>, fallback: string) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try { await fn(); } catch (e) { setError(e instanceof Error && e.message ? e.message : fallback); } finally { inFlight.current = false; setBusy(false); }
  };
  const [saved, setSaved] = useState((item.body ?? '').trim());
  const save = async () => { const body = text.trim(); await editLinearDraft(item.id, body); setSaved(body); };
  const dirty = text.trim() !== saved;
  return (
    <article aria-label={`Draft for ${item.identifier}`} className="h-full overflow-y-auto p-6">
      <h2 className="text-[length:var(--fs-page)] font-semibold">Draft for {item.identifier}</h2>
      <p className="mt-1 text-[length:var(--fs-meta)] text-[var(--text-2)]">{item.identifier} · {item.title} · {item.reason}</p>
      <textarea rows={12} className="st-input mt-4 w-full resize-y" aria-label="Comment" value={text} disabled={busy} onChange={(e) => setText(e.target.value)} />
      {error && <p role="alert" className="mt-2 text-[length:var(--fs-meta)] text-[var(--text-2)]">{error}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button variant="primary" disabled={busy || !text.trim()} onClick={() => void run(async () => { if (dirty) await save(); onPosted((await postLinearDraft(item.id)).url); }, 'The comment was not posted.')}>{busy ? 'Working' : 'Approve and post'}</Button>
        <Button disabled={busy || !dirty || !text.trim()} onClick={() => void run(async () => { await save(); onChanged(); }, 'The edit was not saved.')}>Save edit</Button>
        <Button variant="ghost" disabled={busy} onClick={() => void run(async () => { await dropLinearDraft(item.id); onChanged(); }, 'The draft was not dropped.')}>Drop</Button>
        <span className="text-[length:var(--fs-meta)] text-[var(--text-3)]">Nothing posts until you click.</span>
      </div>
    </article>
  );
}

export function PostedPane({ item, url }: { item: InboxItem; url: string }) {
  const href = safeHref(url);
  return (
    <article aria-label={`Draft for ${item.identifier}`} className="h-full overflow-y-auto p-6">
      <h2 className="text-[length:var(--fs-page)] font-semibold">Draft for {item.identifier}</h2>
      <p role="status" className="mt-2 text-[var(--text-2)]">Posted to {item.identifier}.</p>
      {href && <a className="nk-btn nk-btn-default mt-3 inline-flex" href={href} target="_blank" rel="noreferrer"><ExternalLink size={16} />Open the comment</a>}
    </article>
  );
}
