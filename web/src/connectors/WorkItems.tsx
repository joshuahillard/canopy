import { useEffect, useMemo, useState } from 'react';
import { PageHeader } from '../ui';
import { safeHref } from '../safeHref';
import { useChatMarks } from '../qol/chatMarks';
import { runAction, useConnectors } from './api';
import { NO_FILTER, filterWork, repoOptions, type WorkFilter, type WorkItem } from './workFilter';

interface GhItem { id: string; kind: 'pr' | 'issue'; repo: string; number: number; title: string; url: string; state: WorkItem['state']; author: string; assignees: string[]; at: string }
interface LinearIssue { id: string; identifier: string; title: string; url: string; state?: { name: string; type: string }; team?: { key: string; name: string }; assignee?: { name: string }; creator?: { name: string }; updatedAt?: string }

const fetchItems = async (id: 'github' | 'linear'): Promise<WorkItem[]> => {
  if (id === 'github') {
    const r = await runAction<{ items: GhItem[] }>('github', 'items', { state: 'all' });
    return r.items.map((i) => ({ ...i, source: 'github' as const, ref: `#${i.number}` }));
  }
  const r = await runAction<{ issues: LinearIssue[] }>('linear', 'issues', {});
  return r.issues.map((i): WorkItem => ({
    source: 'linear', id: i.id, kind: 'issue', repo: i.team?.name ?? '', ref: i.identifier, title: i.title, url: i.url,
    state: i.state?.type === 'completed' || i.state?.type === 'canceled' ? 'closed' : 'open',
    author: i.creator?.name ?? '', assignees: i.assignee ? [i.assignee.name] : [], at: i.updatedAt ?? '',
  }));
};

const load = (id: string): WorkFilter => {
  try { return { ...NO_FILTER, ...JSON.parse(localStorage.getItem(`canopy.work.${id}`) ?? '{}') }; } catch { return NO_FILTER; }
};
const field = 'h-7 rounded-[var(--radius-s)] border border-border bg-transparent px-2 text-[length:var(--fs-meta)] text-text';
const fire = (name: string, detail: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));

/** GitHub or Linear work items with filters. Start chat seeds a new chat from the item. */
export function WorkItemsPage({ id, embedded }: { id: 'github' | 'linear'; embedded?: boolean }) {
  const name = id === 'github' ? 'GitHub' : 'Linear';
  const { list } = useConnectors();
  const signedIn = !!list?.find((c) => c.id === id)?.status.signedIn;
  const marks = useChatMarks();
  const [items, setItems] = useState<WorkItem[] | null>(null);
  const [error, setError] = useState('');
  const [f, setF] = useState<WorkFilter>(() => load(id));
  useEffect(() => { setF(load(id)); setItems(null); }, [id]);
  useEffect(() => { localStorage.setItem(`canopy.work.${id}`, JSON.stringify(f)); }, [id, f]);
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    setError('');
    fetchItems(id).then((r) => { if (live) setItems(r); }, (e) => { if (live) setError(e instanceof Error ? e.message : 'Could not load.'); });
    return () => { live = false; };
  }, [id, signedIn]);
  const shown = useMemo(() => filterWork(items ?? [], f), [items, f]);
  const set = (p: Partial<WorkFilter>) => setF((x) => ({ ...x, ...p }));

  const Wrap = embedded ? 'div' : 'main';
  return <Wrap {...(embedded ? {} : { id: 'main', tabIndex: -1, className: 'su-page outline-none' })}>
    <div className={embedded ? 'flex flex-col gap-4' : 'su-card'}>
      {!embedded && <PageHeader title={name} />}
      {list && !signedIn ? <p className="flex items-center gap-2 text-[length:var(--fs-body)] text-text-2">{name} is not signed in.
        <button type="button" className={field} onClick={() => fire('canopy:open-settings', 'connections')}>Open Connections</button></p> : <>
        <div className="mb-3 flex flex-wrap items-center gap-2" role="search" aria-label={`${name} filters`}>
          <input type="search" aria-label="Search title, number or repo" placeholder="Search" value={f.text} onChange={(e) => set({ text: e.target.value })} className={field} />
          <select aria-label={id === 'github' ? 'Repository' : 'Team'} value={f.repo} onChange={(e) => set({ repo: e.target.value })} className={field}>
            <option value="">{id === 'github' ? 'All repositories' : 'All teams'}</option>
            {repoOptions(items ?? []).map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <select aria-label="State" value={f.state} onChange={(e) => set({ state: e.target.value as WorkFilter['state'] })} className={field}>
            <option value="all">Any state</option><option value="open">Open</option><option value="closed">Closed</option>
            {id === 'github' && <option value="merged">Merged</option>}
          </select>
          {id === 'github' && <select aria-label="Type" value={f.kind} onChange={(e) => set({ kind: e.target.value as WorkFilter['kind'] })} className={field}>
            <option value="all">PRs and issues</option><option value="pr">Pull requests</option><option value="issue">Issues</option>
          </select>}
          <input type="text" aria-label="Author or assignee" placeholder="Author or assignee" value={f.person} onChange={(e) => set({ person: e.target.value })} className={field} />
        </div>
        {error ? <p role="alert" className="text-[length:var(--fs-body)] text-text">{error}</p>
          : !items ? <p role="status" className="text-[length:var(--fs-body)] text-text-2">Loading</p>
          : !shown.length ? <p className="text-[length:var(--fs-body)] text-text-2">No matching items.</p>
          : <ul aria-label={`${name} items`}>
            {shown.map((i) => {
              const linked = id === 'linear' ? Object.entries(marks).filter(([, m]) => m.linear?.id === i.id || m.linear?.identifier === i.ref) : [];
              return <li key={i.id} className="flex items-start gap-2 rounded-[var(--radius-s)] px-2 py-1.5 hover:bg-hover">
                <a href={safeHref(i.url)} target="_blank" rel="noreferrer" className="min-w-0 flex-1">
                  <span className="block truncate text-[length:var(--fs-body)] text-text">{i.ref} {i.title}</span>
                  <span className="block truncate text-[length:var(--fs-meta)] text-text-2">{[i.repo, i.kind === 'pr' ? 'PR' : 'Issue', i.state, i.author, i.assignees.join(', ')].filter(Boolean).join(' · ')}</span>
                </a>
                {linked.map(([key, m]) => <button key={key} type="button" className={field} aria-label={`Open chat ${m.title ?? key}`} onClick={() => fire('canopy:open-chat', { key })}>{m.title ?? 'Chat'}</button>)}
                <button type="button" className={field} aria-label={`Start chat about ${i.ref}`} onClick={() => fire('canopy:new-chat', { prompt: `${i.ref} ${i.title}\n${i.url}` })}>Start chat</button>
              </li>;
            })}
          </ul>}
      </>}
    </div>
  </Wrap>;
}
