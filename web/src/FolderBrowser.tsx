import { useEffect, useId, useState } from 'react';
import { ArrowUp, Folder, FolderOpen, HardDrive } from 'lucide-react';
import { Button } from './ui';
import { useProjects } from './projects/projects';
import { GlassOverlay } from './ui/GlassOverlay';
import { listDirs, pickFolder } from './api';
import type { DirListing } from './api';

/** Breadcrumbs for a folder path. A network share (\\server\share) stays one crumb so its path keeps the share root. */
export function folderCrumbs(path: string, sep: string): { label: string; path: string }[] {
  const share = sep === '\\' ? /^\\\\[^\\]+\\[^\\]+/.exec(path)?.[0] : undefined;
  const out = share ? [{ label: share, path: share + sep }] : [];
  let at = share ?? (path.startsWith('/') ? '/' : '');
  for (const part of path.slice(share?.length ?? 0).split(/[\\/]/).filter(Boolean)) {
    const drive = !out.length && sep === '\\';
    at = out.length ? at + sep + part : at + part;
    out.push({ label: part, path: drive ? at + sep : at });
  }
  return out;
}

/** Server-backed folder picker: lists subfolders on the PC that runs Canopy. */
export function FolderBrowser({ open, start, onClose, onChoose }: { open: boolean; start: string; onClose: () => void; onChoose: (path: string) => void }) {
  const titleId = useId();
  const [dir, setDir] = useState<DirListing | null>(null);
  const [error, setError] = useState('');
  const [target, setTarget] = useState('');
  const [typed, setTyped] = useState('');
  // Choose waits for the listing of the folder you went to, so it never returns the previous one.
  const [loading, setLoading] = useState(false);

  useEffect(() => { if (open) setTarget(start); }, [open, start]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setError('');
    setLoading(true);
    listDirs(target).then(d => { if (live) { setDir(d); setLoading(false); } }).catch(async () => {
      // A typed path that does not exist yet: fall back to the home folder.
      if (!live) return;
      if (target) { setTarget(''); return; }
      setLoading(false);
      setError('Could not list folders on this PC.');
    });
    return () => { live = false; };
  }, [open, target]);

  const { projects } = useProjects();
  const suggested = [...(dir?.suggestions ?? []),
    ...projects.filter(p => p.isLocal && !p.archived && p.folder).map(p => ({ name: p.folder!.split(/[\\/]/).filter(Boolean).pop() ?? p.folder!, path: p.folder! }))]
    .filter((s, i, all) => all.findIndex(o => o.path === s.path) === i).slice(0, 6);
  const crumbs = dir ? folderCrumbs(dir.path, dir.sep) : [];

  return <GlassOverlay open={open} onClose={onClose} labelledBy={titleId} className="p-4">
    <h2 id={titleId} className="mb-2 text-[length:var(--fs-title)] font-medium">Choose a project folder</h2>
    <nav aria-label="Current folder" className="mb-2 flex flex-wrap items-center gap-x-1 text-[length:var(--fs-meta)] text-text-2">
      {crumbs.map((c, i) => <button key={i} type="button" onClick={() => setTarget(c.path)} className="rounded-[var(--radius-s)] px-1 py-0.5 hover:bg-hover hover:text-text">{c.label}{i < crumbs.length - 1 ? ' ' + (dir?.sep ?? '/') : ''}</button>)}
    </nav>
    <div className="mb-2 flex flex-wrap items-center gap-1.5">
      <Button icon={ArrowUp} disabled={!dir?.parent} onClick={() => dir?.parent && setTarget(dir.parent)}>Up</Button>
      <Button disabled={!dir} onClick={() => dir && setTarget(dir.home)}>Home</Button>
      {dir?.roots.map(r => <Button key={r} icon={HardDrive} onClick={() => setTarget(r)} aria-label={`Go to ${r}`}>{r}</Button>)}
    </div>
    {suggested.length > 0 && <div aria-label="Suggested" className="mb-2 flex flex-wrap items-center gap-1.5">
      <span className="text-[length:var(--fs-meta)] text-text-2">Suggested</span>
      {suggested.map(s => <Button key={s.path} icon={Folder} title={s.path} onClick={() => setTarget(s.path)}>{s.name}</Button>)}
    </div>}
    <ul aria-label="Folders" className="mb-3 max-h-[40vh] min-h-24 overflow-y-auto rounded-[var(--radius-s)] border border-border">
      {dir?.entries.map(e => <li key={e.path}>
        <button type="button" onClick={() => setTarget(e.path)} className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-[length:var(--fs-body)] hover:bg-hover">
          <Folder size={16} aria-hidden className="shrink-0 text-text-3" /><span className="truncate">{e.name}</span>
        </button>
      </li>)}
      {dir && dir.entries.length === 0 && <li className="px-2 py-3 text-[length:var(--fs-meta)] text-text-3">No subfolders here.</li>}
    </ul>
    {dir?.truncated && <p className="mb-2 text-[length:var(--fs-meta)] text-text-2">Showing the first {dir.entries.length} folders. Type a path below to open one that is not listed.</p>}
    <form className="mb-3 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (typed.trim()) setTarget(typed.trim()); }}>
      <input aria-label="Folder path" placeholder="Type a folder path" value={typed} onChange={(e) => setTyped(e.target.value)} className="st-input min-w-0 flex-1" />
      <Button type="submit" disabled={!typed.trim()}>Go</Button>
    </form>
    {error && <p role="alert" className="mb-2 text-[length:var(--fs-meta)] text-stale">{error}</p>}
    <div className="flex justify-end gap-2">
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!dir || loading} onClick={() => dir && !loading && onChoose(dir.path)}>{dir ? `Select "${crumbs.at(-1)?.label ?? dir.path}"` : 'Select'}</Button>
    </div>
  </GlassOverlay>;
}

/** Opens the system folder window; a client on another PC, or a PC without one, gets the in-app list instead. */
export function FolderPickButton({ start, onChoose, disabled, className }: { start: string; onChoose: (path: string) => void; disabled?: boolean; className?: string }) {
  const [browsing, setBrowsing] = useState(false);
  const [picking, setPicking] = useState(false);
  const pick = () => {
    setPicking(true);
    pickFolder(start.trim()).then(p => { if (p) onChoose(p); }, () => setBrowsing(true)).finally(() => setPicking(false));
  };
  return <>
    <button type="button" aria-label="Choose a folder" title="Choose a folder" disabled={disabled || picking} onClick={pick}
      className={className ?? 'flex h-[var(--control-h-lg)] shrink-0 items-center rounded-[var(--radius-s)] px-1.5 text-text hover:bg-hover'}>
      <FolderOpen size={16} aria-hidden /><span className="ml-1 text-[length:var(--fs-meta)]">Browse</span>
    </button>
    <FolderBrowser open={browsing} start={start.trim()} onClose={() => setBrowsing(false)} onChoose={p => { onChoose(p); setBrowsing(false); }} />
  </>;
}
