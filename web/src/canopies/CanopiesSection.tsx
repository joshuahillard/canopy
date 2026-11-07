import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { CanopyLogo } from './CanopyLogo';
import { useCanopies, type CanopySummary } from './api';
import { openCanopy, useCanopyRoute } from './route';

/** A fold state remembered in localStorage. Open unless saved as folded. */
export function useFold(key: string): [boolean, () => void] {
  const [open, setOpen] = useState(() => localStorage.getItem(key) !== '0');
  useEffect(() => { localStorage.setItem(key, open ? '1' : '0'); }, [key, open]);
  return [open, () => setOpen((o) => !o)];
}

/** A section title that folds and unfolds its section. */
export function FoldTitle({ open, onToggle, label, title }: { open: boolean; onToggle: () => void; label: string; title?: string }) {
  return (
    <button type="button" className="cn-side-fold" aria-expanded={open} title={title} onClick={onToggle}>
      <ChevronRight size={14} aria-hidden className={open ? 'is-open' : ''} />
      <span className="text-[length:var(--fs-floor)] uppercase tracking-wider text-text-2">{label}</span>
    </button>
  );
}

function Row({ c, selected }: { c: CanopySummary; selected: boolean }) {
  return (
    <button type="button" data-nav aria-current={selected ? 'page' : undefined} title={c.name} className={`cn-side-row${selected ? ' is-on' : ''}`} onClick={() => openCanopy(c.id)}>
      <CanopyLogo id={c.id} color={c.color} size={20} />
      <span className="cn-side-name truncate">{c.name}</span>
      <span className={`cn-dot${c.busy ? ' is-busy' : ''}`} aria-hidden />
    </button>
  );
}

/** The Canopies section above projects. Hidden when there are none. */
export function CanopiesSection({ compact, settingsOpen }: { compact: boolean; settingsOpen?: boolean }) {
  const [data] = useCanopies();
  const open = useCanopyRoute();
  const [unfolded, toggle] = useFold('canopy.canopiesFolded');
  if (!data?.canopies.length) return null;
  return (
    <>
      <div className={`aw-nav-section relative mt-4 flex items-center justify-between pb-1 ${compact ? 'px-2' : 'px-5'}`}>
        {compact ? <span className="text-[length:var(--fs-floor)] uppercase tracking-wider text-text-2">Canopies</span> : <FoldTitle open={unfolded} onToggle={toggle} label="Canopies" />}
      </div>
      {(compact || unfolded) && (
        <div className={`cn-side ${compact ? 'px-1' : 'px-3'}`}>
          {data.canopies.map((c) => <Row key={c.id} c={c} selected={open === c.id && !settingsOpen} />)}
        </div>
      )}
    </>
  );
}
