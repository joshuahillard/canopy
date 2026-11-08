import { ChevronRight, FilePlus, FolderPlus } from 'lucide-react';
import { useCallback, useEffect, useState, type KeyboardEvent } from 'react';
import { basename } from './chatRows';

type Entry = { name: string; dir: boolean };
const join = (a: string, b: string) => (a ? `${a}/${b}` : b);

async function list(cwd: string, path: string): Promise<Entry[]> {
  const res = await fetch(`api/explorer?cwd=${encodeURIComponent(cwd)}&path=${encodeURIComponent(path)}`);
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Could not list folder');
  return (await res.json()).entries;
}

async function create(cwd: string, path: string, dir: boolean): Promise<void> {
  const res = await fetch('api/explorer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cwd, path, dir }) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Could not create');
}

function Folder({ cwd, path, name, depth, startOpen }: { cwd: string; path: string; name: string; depth: number; startOpen?: boolean }) {
  const [open, setOpen] = useState(!!startOpen);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [adding, setAdding] = useState<'file' | 'folder' | null>(null);
  const [listError, setListError] = useState('');
  const [createError, setCreateError] = useState('');
  const [pending, setPending] = useState(false);
  const error = createError || listError;
  const load = useCallback(() => list(cwd, path).then((r) => { setEntries(r); setListError(''); }, (e: Error) => setListError(e.message)), [cwd, path]);
  useEffect(() => { if (open && !entries) void load(); }, [open, entries, load]);

  const submit = async (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') { e.stopPropagation(); setAdding(null); setCreateError(''); return; }
    if (e.key !== 'Enter') return;
    const value = e.currentTarget.value.trim();
    if (!value || pending) return;
    setPending(true);
    try { await create(cwd, join(path, value), adding === 'folder'); setAdding(null); setCreateError(''); await load(); }
    catch (err) { setCreateError((err as Error).message); }
    finally { setPending(false); }
  };
  const pad = { paddingLeft: depth * 12 + 4 };
  return <li role="treeitem" aria-expanded={open} aria-label={name}>
    <div className="group flex items-center gap-1 py-0.5 text-[length:var(--fs-body)] text-text" style={pad}>
      <button type="button" aria-label={`${open ? 'Collapse' : 'Expand'} ${name}`} onClick={() => setOpen(!open)} className="flex min-w-0 flex-1 items-center gap-1 text-left">
        <ChevronRight size={12} className={open ? 'rotate-90' : ''} aria-hidden />
        <span className="truncate">{name}</span>
      </button>
      <button type="button" aria-label={`New file in ${name}`} disabled={pending} onClick={() => { setOpen(true); setAdding('file'); }} className="text-text-2 hover:text-text disabled:opacity-50"><FilePlus size={13} aria-hidden /></button>
      <button type="button" aria-label={`New folder in ${name}`} disabled={pending} onClick={() => { setOpen(true); setAdding('folder'); }} className="text-text-2 hover:text-text disabled:opacity-50"><FolderPlus size={13} aria-hidden /></button>
    </div>
    {open && <ul role="group">
      {adding && <li role="none" style={{ paddingLeft: (depth + 1) * 12 + 4 }}>
        <input autoFocus disabled={pending} aria-busy={pending} aria-label={adding === 'file' ? 'New file name' : 'New folder name'} placeholder={adding === 'file' ? 'File name' : 'Folder name'} onKeyDown={submit} className="w-full rounded border border-border bg-transparent px-1 disabled:opacity-50 text-[length:var(--fs-body)] text-text" />
      </li>}
      {error && <li role="alert" className="text-[length:var(--fs-meta)] text-text-2" style={{ paddingLeft: (depth + 1) * 12 + 4 }}>{error}</li>}
      {entries?.map(en => en.dir
        ? <Folder key={en.name} cwd={cwd} path={join(path, en.name)} name={en.name} depth={depth + 1} />
        : <li key={en.name} role="treeitem" aria-label={en.name} className="truncate py-0.5 text-[length:var(--fs-body)] text-text" style={{ paddingLeft: (depth + 1) * 12 + 16 }}>{en.name}</li>)}
    </ul>}
  </li>;
}

export function Explorer({ cwd }: { cwd: string }) {
  const name = basename(cwd);
  return <nav aria-label="Files" className="shrink-0 border-t border-border px-2 py-2">
    <ul role="tree" aria-label={`Files in ${name}`} className="max-h-64 overflow-y-auto"><Folder key={cwd} cwd={cwd} path="" name={name} depth={0} /></ul>
  </nav>;
}
