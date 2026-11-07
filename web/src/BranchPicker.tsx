import { useEffect, useRef, useState } from 'react';
import { Check, GitBranch } from 'lucide-react';

type Branches = { current: string; branches: string[] };

/** The project's live git branch; click to search the local branches and switch. */
export function BranchPicker({ projectId }: { projectId: string }) {
  const url = `api/projects/${encodeURIComponent(projectId)}/branches`;
  // undefined while loading, null when the folder is not a git repository.
  const [data, setData] = useState<Branches | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setData(undefined);
    const controller = new AbortController();
    fetch(url, { signal: controller.signal })
      .then(r => r.ok ? r.json() as Promise<Branches> : null)
      .then(d => { if (!controller.signal.aborted) setData(d); })
      .catch(() => { if (!controller.signal.aborted) setData(null); });
    return () => controller.abort();
  }, [url]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);

  const pick = async (branch: string) => {
    if (branch === data?.current) { setOpen(false); return; }
    setError('');
    try {
      const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ branch }) });
      const body = await response.json() as Branches & { error?: string };
      if (!response.ok) { setError(body.error ?? 'Could not switch branches.'); return; }
      setData(body);
      setOpen(false);
    } catch { setError('Could not switch branches.'); }
  };

  const shown = (data?.branches ?? []).filter(b => b.toLowerCase().includes(query.trim().toLowerCase()));
  return <div ref={box} className="relative inline-flex min-w-0">
    <button type="button" aria-haspopup="listbox" aria-expanded={open} title="Switch branch" disabled={!data}
      onClick={() => { setOpen(o => !o); setQuery(''); setError(''); }}
      className="inline-flex min-w-0 items-center gap-1.5 rounded-[var(--radius-s)] px-1 py-1 hover:bg-hover focus-visible:outline-2 focus-visible:outline-accent-text">
      <GitBranch size={13} aria-hidden className="shrink-0" /><span className="truncate">{data === null ? 'Not a git repository' : data?.current ?? 'current branch'}</span>
    </button>
    {open && <div className="cg-glass-sm absolute left-0 top-full z-50 mt-1 w-64 rounded-[var(--radius-m)] p-2 text-text">
      <input aria-label="Search branches" autoFocus value={query} onChange={e => setQuery(e.target.value)} placeholder="Search branches" autoComplete="off" spellCheck={false} className="st-input" />
      {error && <p role="alert" className="px-1 pt-2 text-[length:var(--fs-meta)] text-stale">{error}</p>}
      <ul role="listbox" aria-label="Branches" className="mt-1 max-h-60 overflow-auto">
        {shown.map(b => <li key={b} role="option" aria-selected={b === data?.current}>
          <button type="button" onClick={() => void pick(b)} className="st-row w-full cursor-pointer text-left hover:bg-hover">
            <span className="truncate">{b}</span>{b === data?.current && <Check size={13} aria-hidden className="shrink-0" />}
          </button>
        </li>)}
        {shown.length === 0 && <li className="px-1 py-2 text-text-2">No matching branches</li>}
      </ul>
    </div>}
  </div>;
}
