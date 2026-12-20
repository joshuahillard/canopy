import { useEffect, useId, useRef, useState } from 'react';
import { ExternalLink, Pencil } from 'lucide-react';
import { Button } from '../ui';
import { GlassOverlay } from '../ui/GlassOverlay';
import { BrandLogo } from '../logos';
import { setMark, useChatMarks } from '../qol/chatMarks';
import type { LinkedIssue } from '../qol/chatMarks';
import { runAction, useConnectors } from './api';
import { request } from '../request';
import { safeHref } from '../safeHref';
import { linearComment } from './linearComment';
import { pickIssue } from './linearPick';
import type { Picked } from './linearPick';

type Issue = LinkedIssue & { state?: string; stateType?: string };
type Message = { mine: boolean; text: string };
const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

const sentLinks = new Map<string, string>();
const picks = new Map<string, Picked<Issue>>();

const exact = async (key: string) => (await runAction<{ issues: Issue[] }>('linear', 'issues', { query: key })).issues.find((i) => i.identifier === key) ?? null;

/** Chat header button: comment on the Linear issue this chat is about (linked, branch, chat text or title). The comment is drafted from the chat in the shape
 *  of your recent comments on that issue's team, and posts only from the preview. Hidden until Linear is connected. */
export function ChatLinearButton({ sessionKey, liveId, branch, messages, title }: { sessionKey: string; liveId?: string | null; branch?: string; messages: Message[]; title?: string }) {
  const texts = messages.map((m) => m.text).reverse();
  const { list } = useConnectors();
  const linked = useChatMarks()[sessionKey]?.linear;
  const [open, setOpen] = useState<false | 'preview' | 'pick'>(false);
  const [picked, setPicked] = useState<Picked<Issue> | null>(picks.get(sessionKey) ?? null);
  const connected = !!sessionKey && !!list?.find((c) => c.id === 'linear')?.status.signedIn;
  const textKey = `${texts.length}:${texts[0]?.length ?? 0}`;
  useEffect(() => {
    setPicked(picks.get(sessionKey) ?? null);
    if (!connected || linked || picks.has(sessionKey)) return;
    let live = true;
    let all: Promise<Issue[]> | undefined;
    pickIssue<Issue>({ branch, texts, title, lookup: exact, assigned: () => (all ??= runAction<{ issues: Issue[] }>('linear', 'issues', {}).then((r) => r.issues)) })
      .then((p) => { if (p && live) { picks.set(sessionKey, p); setPicked(p); } }, () => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, sessionKey, linked?.id, branch, title, textKey]);
  const target: Picked<Issue> | null = linked ? { issue: linked, source: 'linked' } : picked;
  // The server drafts a comment when this chat finishes a step, so it needs the issue this button resolved.
  const issue = target?.issue;
  useEffect(() => {
    if (!liveId || !issue) return;
    const { id, identifier, title, url } = issue;
    if (sentLinks.get(liveId) === id) return;
    sentLinks.set(liveId, id);
    void request(`/api/sessions/${encodeURIComponent(liveId)}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ linearIssue: { id, identifier, title, url } }) }).catch(() => { if (sentLinks.get(liveId) === id) sentLinks.delete(liveId); });
  }, [liveId, issue?.id]);
  if (!connected) return null;
  const label = target ? `Comment on ${target.issue.identifier}` : 'Link a Linear issue';
  return <>
    <Button variant="ghost" onClick={() => setOpen(target ? 'preview' : 'pick')} title={target ? `${target.issue.title} (${target.source === 'linked' ? 'linked' : `found from ${target.source}`})` : label} aria-label={label}>
      <BrandLogo kind="linear" size={14} />{target && <span className="aw-hdr-label">{target.issue.identifier}</span>}
    </Button>
    {target && <button type="button" onClick={() => setOpen('pick')} title="Change Linear issue" aria-label="Change Linear issue" className="nk-icon-btn"><Pencil size={13} aria-hidden /></button>}
    {open && <LinearDialog sessionKey={sessionKey} target={target?.issue} linked={linked} messages={messages} startPicking={open === 'pick'} onClose={() => setOpen(false)} />}
  </>;
}

function LinearDialog({ sessionKey, target, linked, messages, startPicking, onClose }: { sessionKey: string; target?: Issue; linked?: LinkedIssue; messages: Message[]; startPicking: boolean; onClose: () => void }) {
  const titleId = useId();
  const [picking, setPicking] = useState(startPicking || !target);
  const [body, setBody] = useState('');
  const [drafting, setDrafting] = useState(false);
  const [basis, setBasis] = useState('');
  const drafted = useRef('');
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

  useEffect(() => {
    if (picking || !target || drafted.current === target.id) return;
    let live = true;
    setDrafting(true); setBasis(''); setError('');
    runAction<{ body: string; basis: string }>('linear', 'draft', { issueId: target.id, messages })
      .then((r) => { if (live) { setBody(r.body); setBasis(r.basis); drafted.current = target.id; } },
        (e) => { if (live) { setBody(linearComment({ reply: [...messages].reverse().find((m) => !m.mine)?.text, date: new Date() })); setError(`Could not draft from the chat: ${msg(e)}`); } })
      .finally(() => { if (live) setDrafting(false); });
    return () => { live = false; };
    // One draft per issue: relinking the same issue or later chat messages never overwrite an edited comment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picking, target?.id]);

  const link = ({ id, identifier, title, url }: Issue) => { setMark(sessionKey, { linear: { id, identifier, title, url } }); picks.delete(sessionKey); setPicking(false); };
  const post = async () => {
    if (!target || !body.trim()) return;
    setPosting(true); setError('');
    try {
      setPosted((await runAction<{ url: string }>('linear', 'comment', { issueId: target.id, body, confirm: true })).url);
      if (!linked) link(target);
    }
    catch (e) { setError(msg(e)); } finally { setPosting(false); }
  };

  return <GlassOverlay open onClose={onClose} labelledBy={titleId} className="p-4">
    <h2 id={titleId} className="mb-2 flex items-center gap-2 text-[length:var(--fs-title)] font-medium"><BrandLogo kind="linear" size={15} />{picking ? 'Link a Linear issue' : 'Linear issue'}</h2>
    {picking ? <>
      <input className="st-input mb-2 w-full" aria-label="Find an issue" placeholder="Search, or an ID like CEOPS-51. Empty shows your open issues." autoFocus value={query} onChange={(e) => setQuery(e.target.value)} />
      <ul aria-label="Issues" className="mb-3 max-h-[40vh] min-h-24 overflow-y-auto rounded-[var(--radius-s)] border border-border">
        {issues?.map((i) => <li key={i.id}>
          <button type="button" onClick={() => link(i)} className="flex w-full items-baseline gap-2 px-2 py-1.5 text-left text-[length:var(--fs-body)] hover:bg-hover">
            <span className="shrink-0 text-text-3">{i.identifier}</span><span className="min-w-0 flex-1 truncate">{i.title}</span>{i.state && <span className="shrink-0 text-[length:var(--fs-meta)] text-text-3">{i.state}</span>}
          </button>
        </li>)}
        {issues?.length === 0 && <li className="px-2 py-3 text-[length:var(--fs-meta)] text-text-3">No issues found.</li>}
        {!issues && !error && <li className="px-2 py-3 text-[length:var(--fs-meta)] text-text-3">Loading</li>}
      </ul>
    </> : target && <>
      <a href={safeHref(target.url)} target="_blank" rel="noreferrer" className="mb-3 flex items-baseline gap-2 rounded-[var(--radius-s)] border border-border px-2 py-1.5 text-[length:var(--fs-body)] hover:bg-hover">
        <span className="shrink-0 text-text-3">{target.identifier}</span><span className="min-w-0 flex-1 truncate">{target.title}</span><ExternalLink size={12} aria-hidden className="shrink-0 text-text-3" />
      </a>
      <textarea className="st-input mb-1 max-h-[30vh] min-h-24 w-full text-[length:var(--fs-meta)]" aria-label="Comment" aria-busy={drafting} disabled={drafting} value={drafting ? '' : body} onChange={(e) => setBody(e.target.value)} />
      <p className="mb-3 text-[length:var(--fs-meta)] text-text-3">{drafting ? 'Drafting from this chat in the shape of your recent comments on this team.' : basis ? `Drafted from this chat in the shape of ${basis}. Edit before posting.` : ''}</p>
      {posted && <p role="status" className="mb-2 text-[length:var(--fs-meta)]">Posted. <a href={safeHref(posted)} target="_blank" rel="noreferrer" className="text-accent-text underline">Open the comment</a></p>}
    </>}
    {error && <p role="alert" className="mb-2 text-[length:var(--fs-meta)] text-stale">{error}</p>}
    <div className="flex justify-end gap-2">
      {!picking && linked && <Button onClick={() => { setMark(sessionKey, { linear: undefined }); onClose(); }}>Unlink</Button>}
      {!picking && <Button onClick={() => { setPosted(''); setPicking(true); }}>Change issue</Button>}
      <Button onClick={onClose}>{picking ? 'Cancel' : 'Close'}</Button>
      {!picking && <Button variant="primary" disabled={drafting || !body.trim() || posting || !!posted} onClick={() => void post()}>{posting ? 'Posting' : posted ? 'Posted' : 'Post comment'}</Button>}
    </div>
  </GlassOverlay>;
}
