import { useEffect, useId, useState } from 'react';
import { ArrowUp, Folder, FolderOpen, HardDrive } from 'lucide-react';
import { Button } from './ui';
import { GlassOverlay } from './ui/GlassOverlay';
import { listDirs, pickFolder } from './api';
import type { DirListing } from './api';

/** Server-backed folder picker: lists subfolders on the PC that runs Canopy. */
export function FolderBrowser({ open, start, onClose, onChoose }: { open: boolean; start: string; onClose: () => void; onChoose: (path: string) => void }) {
  const titleId = useId();
  const [dir, setDir] = useState<DirListing | null>(null);
  const [error, setError] = useState('');
  const [target, setTarget] = useState('');

  useEffect(() => { if (open) setTarget(start); }, [open, start]);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setError('');
    listDirs(target).then(d => { if (live) setDir(d); }).catch(async () => {
      // A typed path that does not exist yet: fall back to the home folder.
      if (!live) return;
      if (target) { setTarget(''); return; }
      setError('Could not list folders on this PC.');
    });
    return () => { live = false; };
  }, [open, target]);

  const crumbs = dir ? dir.path.split(/[\\/]/).filter(Boolean) : [];
  const crumbPath = (i: number) => {
    if (!dir) return '';
    const head = dir.path.startsWith('/') ? '/' : '';
    const joined = crumbs.slice(0, i + 1).join(dir.sep);
    return dir.sep === '\\' && i === 0 ? joined + '\\' : head + joined;
  };

  return <GlassOverlay open={open} onClose={onClose} labelledBy={titleId} className="p-4">
    <h2 id={titleId} className="mb-2 text-[length:var(--fs-title)] font-medium">Choose a folder</h2>
    <nav aria-label="Current folder" className="mb-2 flex flex-wrap items-center gap-x-1 text-[length:var(--fs-meta)] text-text-2">
      {crumbs.map((c, i) => <button key={i} type="button" onClick={() => setTarget(crumbPath(i))} className="rounded-[var(--radius-s)] px-1 py-0.5 hover:bg-hover hover:text-text">{c}{i < crumbs.length - 1 ? ' ' + (dir?.sep ?? '/') : ''}</button>)}
    </nav>
    <div className="mb-2 flex flex-wrap items-center gap-1.5">
      <Button icon={ArrowUp} disabled={!dir?.parent} onClick={() => dir?.parent && setTarget(dir.parent)}>Up</Button>
      <Button disabled={!dir} onClick={() => dir && setTarget(dir.home)}>Home</Button>
      {dir?.roots.map(r => <Button key={r} icon={HardDrive} onClick={() => setTarget(r)} aria-label={`Go to ${r}`}>{r}</Button>)}
    </div>
    <ul aria-label="Folders" className="mb-3 max-h-[40vh] min-h-24 overflow-y-auto rounded-[var(--radius-s)] border border-border">
      {dir?.entries.map(e => <li key={e.path}>
        <button type="button" onClick={() => setTarget(e.path)} className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-[length:var(--fs-body)] hover:bg-hover">
          <Folder size={13} aria-hidden className="shrink-0 text-text-3" /><span className="truncate">{e.name}</span>
        </button>
      </li>)}
      {dir && dir.entries.length === 0 && <li className="px-2 py-3 text-[length:var(--fs-meta)] text-text-3">No subfolders here.</li>}
    </ul>
    {error && <p role="alert" className="mb-2 text-[length:var(--fs-meta)] text-stale">{error}</p>}
    <div className="flex justify-end gap-2">
      <Button onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!dir} onClick={() => dir && onChoose(dir.path)}>Choose this folder</Button>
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
      className={className ?? 'grid size-6 shrink-0 place-items-center rounded-[var(--radius-s)] text-text-2 hover:bg-hover hover:text-text'}>
      <FolderOpen size={14} aria-hidden />
    </button>
    <FolderBrowser open={browsing} start={start.trim()} onClose={() => setBrowsing(false)} onChoose={p => { onChoose(p); setBrowsing(false); }} />
  </>;
}
