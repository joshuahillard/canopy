import { useEffect, useState } from 'react';
import { Button } from './ui/buttons';

export type QueueItem = { id: string; source: string; kind: string; title: string; body: string; target: string };

async function call(method: string, url: string, body?: unknown) {
  const res = await fetch(url, { method, headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

/** Pending drafts from agents, each answered with one click: Approve, Edit then Send, or Drop. `initial` is for tests. */
export function ApprovalQueue({ initial = [] }: { initial?: QueueItem[] }) {
  const [items, setItems] = useState<QueueItem[]>(initial);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    call('GET', 'api/approval-queue').then((r) => setItems(r.items ?? [])).catch(() => {});
    const es = new EventSource('api/stream');
    es.addEventListener('approvalQueue', (e) => { try { setItems(JSON.parse((e as MessageEvent).data).items ?? []); } catch { /* ignore a bad frame */ } });
    return () => es.close();
  }, []);

  const send = async (id: string, decision: 'approve' | 'edit' | 'drop', body?: string) => {
    setError('');
    try {
      await call('POST', `api/approval-queue/${id}`, { decision, body });
      setItems((cur) => cur.filter((i) => i.id !== id));
      setEditing((e) => (e?.id === id ? null : e));
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not send the decision.'); }
  };

  if (!items.length) return null;
  return (
    <section aria-label="Approval queue" className="aw-attention aw-attention-dock aq-card">
      <div className="aq-head"><span>Approve</span><span className="aq-count">{items.length}</span></div>
      {error && <p role="alert" className="aq-error">{error}</p>}
      {items.slice(0, 5).map((i) => (
        <article key={i.id} className="aq-item">
          <h3 className="aq-title">{i.title}</h3>
          <p className="aq-meta">{i.source} · {i.kind}{i.target ? ` · ${i.target}` : ''}</p>
          {editing?.id === i.id
            ? <textarea className="aq-edit" aria-label={`Edit ${i.title}`} value={editing.text} onChange={(e) => setEditing({ id: i.id, text: e.target.value })} rows={6} autoFocus />
            : <p className="aq-body">{i.body}</p>}
          <div className="aq-actions">
            {editing?.id === i.id ? <>
              <Button variant="primary" disabled={!editing.text.trim()} onClick={() => send(i.id, 'edit', editing.text)}>Send</Button>
              <Button onClick={() => setEditing(null)}>Cancel</Button>
            </> : <>
              <Button variant="primary" onClick={() => send(i.id, 'approve')}>Approve</Button>
              <Button onClick={() => setEditing({ id: i.id, text: i.body })}>Edit</Button>
              <Button variant="ghost" onClick={() => send(i.id, 'drop')}>Drop</Button>
            </>}
          </div>
        </article>
      ))}
      {items.length > 5 && <p className="aq-meta aq-more">and {items.length - 5} more</p>}
    </section>
  );
}
