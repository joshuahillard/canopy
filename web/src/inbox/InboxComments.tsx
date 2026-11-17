import { useRef, useState } from 'react';
import { runAction } from '../connectors/api';
import type { InboxComment, InboxItem } from '../connectors/inboxModel';
import { Markdown } from '../markdown';
import { GithubCommentBody } from './githubCommentRender';
import { ago } from '../sidebarRows';
import { Button } from '../ui';

// Posting is wired for GitHub and Linear only.
const canReply = (item: InboxItem) => item.provider === 'github' || item.provider === 'linear';

interface BoxProps { item: InboxItem; parent?: InboxComment; start?: string; onDone: () => void; onCancel?: () => void }

function ReplyBox({ item, parent, start = '', onDone, onCancel }: BoxProps) {
  const [text, setText] = useState(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const inFlight = useRef(false);
  const post = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    const body = text.trim();
    setBusy(true);
    setError('');
    try {
      if (item.provider === 'linear') await runAction('linear', 'comment', { issueId: item.id, body, parentId: parent?.id, confirm: true });
      else await runAction('github', 'comment', { kind: item.kind, repo: item.repo, number: item.number, body, confirm: true });
      setText('');
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The reply was not posted.');
    } finally { inFlight.current = false; setBusy(false); }
  };

  return (
    <div className="mt-2 flex flex-col gap-2">
      <textarea rows={3} className="st-input resize-y" aria-label={parent ? 'Reply to comment' : 'Write a reply'} placeholder="Write your reply" value={text} disabled={busy} autoFocus={!!parent} onChange={(e) => setText(e.target.value)} />
      {error && <p role="alert" className="text-[length:var(--fs-meta)] text-[var(--text-2)]">{error}</p>}
      <div className="flex gap-2">
        <Button variant="primary" disabled={busy || !text.trim()} onClick={() => void post()}>{busy ? 'Posting' : 'Reply'}</Button>
        {onCancel && <Button variant="ghost" onClick={onCancel}>Cancel</Button>}
      </div>
    </div>
  );
}

function Entry({ item, c, depth, onPosted }: { item: InboxItem; c: InboxComment; depth: number; onPosted: () => void }) {
  const [replying, setReplying] = useState(false);
  const quote = item.provider === 'github' ? `> ${c.body.trim().split('\n')[0]}\n\n` : '';
  return (
    <li className={depth ? 'ml-3 border-l border-[var(--border)] pl-3' : ''}>
      <div className="text-[length:var(--fs-meta)] text-[var(--text-2)]"><strong className="text-[var(--text)]">{c.author}</strong> · {ago(Date.parse(c.createdAt) || Date.now(), Date.now())}</div>
      {item.provider === 'github' ? <GithubCommentBody text={c.body} /> : <Markdown text={c.body} />}
      {depth === 0 && !replying && canReply(item) && <button type="button" className="text-[length:var(--fs-meta)] text-[var(--text)] underline" onClick={() => setReplying(true)}>Reply</button>}
      {replying && <ReplyBox item={item} parent={c} start={quote} onDone={() => { setReplying(false); onPosted(); }} onCancel={() => setReplying(false)} />}
      {c.replies.length > 0 && <ul className="mt-2 flex flex-col gap-3">{c.replies.map((r) => <Entry key={r.id} item={item} c={r} depth={depth + 1} onPosted={onPosted} />)}</ul>}
    </li>
  );
}

export function InboxComments({ item, comments, onPosted }: { item: InboxItem; comments: InboxComment[]; onPosted: () => void }) {
  const count = comments.reduce((n, c) => n + 1 + c.replies.length, 0);
  return (
    <section aria-label="Comments" className="mt-6 flex flex-col gap-3">
      <h3 className="text-[length:var(--fs-title)] font-semibold">{count} {count === 1 ? 'comment' : 'comments'}</h3>
      <ul className="flex flex-col gap-4">{comments.map((c) => <Entry key={c.id} item={item} c={c} depth={0} onPosted={onPosted} />)}</ul>
      {canReply(item) && <ReplyBox item={item} onDone={onPosted} />}
    </section>
  );
}
