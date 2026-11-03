import { useEffect, useId, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Button } from '../ui';
import { GlassOverlay } from '../ui/GlassOverlay';
import { BrandLogo } from '../logos';
import { setMark, useChatMarks } from '../qol/chatMarks';
import type { LinkedIssue } from '../qol/chatMarks';
import { runAction, useConnectors } from './api';
import { safeHref } from '../safeHref';

type Issue = LinkedIssue & { state?: { name: string } };
const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

/** Chat header button: link this chat to a Linear issue and post a reply to it as a comment. Hidden until Linear is connected. */
export function ChatLinearButton({ sessionKey, lastReply }: { sessionKey: string; lastReply?: string }) {
  const { list } = useConnectors();
  const linked = useChatMarks()[sessionKey]?.linear;
  const [open, setOpen] = useState(false);
  if (!sessionKey || !list?.find((c) => c.id === 'linear')?.status.signedIn) return null;
  return <>
    <button type="button" onClick={() => setOpen(true)} title={linked ? `${linked.identifier}: ${linked.title}` : 'Link a Linear issue'}
      aria-label={linked ? `Linear issue ${linked.identifier}` : 'Link a Linear issue'}
      className="nk-icon-btn inline-flex w-auto items-center gap-1.5 px-2 text-[12px] text-text-2">
      <BrandLogo kind="linear" size={14} />{linked && <span className="aw-hdr-label">{linked.identifier}</span>}
    </button>
    {open && <LinearDialog sessionKey={sessionKey} linked={linked} lastReply={lastReply} onClose={() => setOpen(false)} />}
  </>;
}

function LinearDialog({ sessionKey, linked, lastReply, onClose }: { sessionKey: string; linked?: LinkedIssue; lastReply?: string; onClose: () => void }) {
  const titleId = useId();
  const [picking, setPicking] = useState(!linked);
  const [query, setQuery] = useState('');
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [error, setError] = useState('');
  const [posting, setPosting] = useState(false);
  const [posted, setPosted] = useState('');

  useEffect(() => {
    if (!picking) return;
    let live = true;
    const t = setTimeout(() => {
      runAction<{ issues: Issue[] }>('linear', 'issues', { query })
        .then((r) => { if (live) { setIssues(r.issues); setError(''); } }, (e) => { if (live) setError(msg(e)); });
    }, query ? 300 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [picking, query]);

  const link = ({ id, identifier, title, url }: Issue) => { setMark(sessionKey, { linear: { id, identifier, title, url } }); setPicking(false); setPosted(''); };
  const post = async () => {
    if (!linked || !lastReply) return;
    setPosting(true); setError('');
    try { setPosted((await runAction<{ url: string }>('linear', 'comment', { issueId: linked.id, body: lastReply, confirm: true })).url); }
    catch (e) { setError(msg(e)); } finally { setPosting(false); }
  };

  return <GlassOverlay open onClose={onClose} labelledBy={titleId} className="p-4">
    <h2 id={titleId} className="mb-2 flex items-center gap-2 text-[14px] font-medium"><BrandLogo kind="linear" size={15} />{picking ? 'Link a Linear issue' : 'Linear issue'}</h2>
    {picking ? <>
      <input className="st-input mb-2 w-full" aria-label="Find an issue" placeholder="Search, or an ID like CEOPS-51. Empty shows your open issues." autoFocus value={query} onChange={(e) => setQuery(e.target.value)} />
      <ul aria-label="Issues" className="mb-3 max-h-[40vh] min-h-24 overflow-y-auto rounded-[var(--radius-s)] border border-border">
        {issues?.map((i) => <li key={i.id}>
          <button type="button" onClick={() => link(i)} className="flex w-full items-baseline gap-2 px-2 py-1.5 text-left text-[13px] hover:bg-hover">
            <span className="shrink-0 text-text-3">{i.identifier}</span><span className="min-w-0 flex-1 truncate">{i.title}</span>{i.state && <span className="shrink-0 text-[12px] text-text-3">{i.state.name}</span>}
          </button>
        </li>)}
        {issues?.length === 0 && <li className="px-2 py-3 text-[12px] text-text-3">No issues found.</li>}
        {!issues && !error && <li className="px-2 py-3 text-[12px] text-text-3">Loading</li>}
      </ul>
    </> : linked && <>
      <a href={safeHref(linked.url)} target="_blank" rel="noreferrer" className="mb-3 flex items-baseline gap-2 rounded-[var(--radius-s)] border border-border px-2 py-1.5 text-[13px] hover:bg-hover">
        <span className="shrink-0 text-text-3">{linked.identifier}</span><span className="min-w-0 flex-1 truncate">{linked.title}</span><ExternalLink size={12} aria-hidden className="shrink-0 text-text-3" />
      </a>
      <p className="mb-1 text-[12px] text-text-2">{lastReply ? 'The latest reply in this chat, posted as a comment:' : 'This chat has no reply to post yet.'}</p>
      {lastReply && <pre className="mb-3 max-h-[30vh] overflow-y-auto whitespace-pre-wrap rounded-[var(--radius-s)] border border-border p-2 text-[12px] text-text-2">{lastReply}</pre>}
      {posted && <p role="status" className="mb-2 text-[12px]">Posted. <a href={safeHref(posted)} target="_blank" rel="noreferrer" className="text-accent-text underline">Open the comment</a></p>}
    </>}
    {error && <p role="alert" className="mb-2 text-[12px] text-stale">{error}</p>}
    <div className="flex justify-end gap-2">
      {!picking && <Button onClick={() => { setMark(sessionKey, { linear: undefined }); onClose(); }}>Unlink</Button>}
      {!picking && <Button onClick={() => setPicking(true)}>Change issue</Button>}
      <Button onClick={onClose}>{picking ? 'Cancel' : 'Close'}</Button>
      {!picking && <Button variant="primary" disabled={!lastReply || posting || !!posted} onClick={() => void post()}>{posting ? 'Posting' : posted ? 'Posted' : 'Post to Linear'}</Button>}
    </div>
  </GlassOverlay>;
}
