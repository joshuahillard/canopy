import { useState } from 'react';
import { Button } from '../ui';
import { Markdown } from '../markdown';
import { ago } from '../sidebarRows';
import { runAction } from '../connectors/api';
import type { InboxComment, InboxItem } from '../connectors/inboxModel';

const msg = (e: unknown) => (e instanceof Error ? e.message : 'Could not post the comment.');

const NL = String.fromCharCode(10);
const quoteOf = (body: string) => '> ' + (body.split(NL)[0] ?? '').trim() + NL + NL;

function post(item: InboxItem, body: string, parentId?: string) {
  return item.provider === 'linear'
    ? runAction('linear', 'comment', { issueId: item.id, body, ...(parentId && { parentId }), confirm: true })
    : runAction('github', 'comment', { kind: item.kind, repo: item.repo, number: item.number, body, confirm: true });
}

function ReplyBox({ item, parentId, quote, onDone, onCancel, autoFocus }: { item: InboxItem; parentId?: string; quote?: string; onDone: () => void; onCancel?: () => void; autoFocus?: boolean }) {
  const [text, setText] = useState(quote ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const send = async () => {
    setBusy(true); setError('');
    try { await post(item, text, parentId); setText(''); onDone(); } catch (e) { setError(msg(e)); } finally { setBusy(false); }
  };
  return <div className="mt-2 flex flex-col gap-2">
    <textarea aria-label={parentId ? 'Reply to comment' : 'Write a reply'} autoFocus={autoFocus} rows={3} value={text} onChange={(e) => setText(e.target.value)} disabled={busy}
      placeholder="Write a reply" className="st-input !min-h-0 resize-y py-2" />
    {error && <p role="alert" className="text-[length:var(--fs-body)] text-[color:var(--text-primary)]">{error}</p>}
    <div className="flex gap-2">
      <Button variant="primary" disabled={busy || !text.trim()} onClick={() => void send()}>{busy ? 'Posting' : 'Reply'}</Button>
      {onCancel && <Button variant="ghost" onClick={onCancel}>Cancel</Button>}
    </div>
  </div>;
}

function Comment({ c, item, depth, onPosted }: { c: InboxComment; item: InboxItem; depth: number; onPosted: () => void }) {
  const [replying, setReplying] = useState(false);
  const canReply = depth === 0;
  return <li className={depth ? 'ml-4 border-l border-[var(--border)] pl-3' : ''}>
    <p className="text-[length:var(--fs-meta)] text-[color:var(--text-2)]"><span className="font-medium text-[color:var(--text-primary)]">{c.author}</span> · {ago(Date.parse(c.createdAt) || Date.now(), Date.now())}</p>
    <div className="text-[length:var(--fs-body)] text-[color:var(--text-primary)]"><Markdown text={c.body} /></div>
    {canReply && !replying && <button type="button" className="mt-1 text-[length:var(--fs-meta)] text-[color:var(--text-2)] underline" onClick={() => setReplying(true)}>Reply</button>}
    {replying && <ReplyBox item={item} parentId={c.id} quote={item.provider === 'github' ? quoteOf(c.body) : undefined} autoFocus onCancel={() => setReplying(false)} onDone={() => { setReplying(false); onPosted(); }} />}
    {c.replies?.length > 0 && <ul className="mt-2 flex flex-col gap-3">{c.replies.map((r) => <Comment key={r.id} c={r} item={item} depth={depth + 1} onPosted={onPosted} />)}</ul>}
  </li>;
}

export function InboxComments({ item, comments, onPosted }: { item: InboxItem; comments: InboxComment[]; onPosted: () => void }) {
  const count = comments.reduce((n, c) => n + 1 + (c.replies?.length ?? 0), 0);
  return <section aria-label="Comments" className="mt-6">
    <h3 className="text-[length:var(--fs-title)] font-semibold text-[color:var(--text-primary)]">{count} {count === 1 ? 'comment' : 'comments'}</h3>
    <ul className="mt-3 flex flex-col gap-4">{comments.map((c) => <Comment key={c.id} c={c} item={item} depth={0} onPosted={onPosted} />)}</ul>
    <ReplyBox item={item} onDone={onPosted} />
  </section>;
}
