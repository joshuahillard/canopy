import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import { Plus, Search } from 'lucide-react';
import { ProjectRow } from './projects/ProjectRow';
import type { ServerProject } from './projects/projects';
import { arrowNav, navCls } from './sidebarMenus';

export type SheetProject = { project: ServerProject; selected: boolean; online: boolean; fallbackColor: string; count: number; busy: number; onSelect: () => void };

/** The frosted project list that opens over Recents: search on top, the rows, New project at the foot. */
export function ProjectSheet(p: {
  nav: RefObject<HTMLElement | null>;
  items: SheetProject[];
  editor: string | null;
  /** Close and send focus back to the Projects item (false: the click went elsewhere). */
  onClose: (refocus: boolean) => void;
  onNew?: () => void;
  newOpen: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? p.items.filter((x) => `${x.project.name} ${x.project.folder ?? ''}`.toLowerCase().includes(t)) : p.items;
  }, [q, p.items]);

  // The sheet covers the column from just under the last item to just above the footer.
  useLayoutEffect(() => {
    const nav = p.nav.current, el = ref.current;
    if (!nav || !el) return;
    const place = () => {
      const n = nav.getBoundingClientRect();
      const last = (nav.querySelector('[data-nav-id="cloud"]') ?? nav.querySelector('[data-nav-id="projects"]'))?.getBoundingClientRect();
      const foot = nav.querySelector('[data-nav-footer]')?.getBoundingClientRect();
      el.style.top = `${(last?.bottom ?? n.top) - n.top + 8}px`;
      el.style.bottom = `${foot ? n.bottom - foot.top + 8 : 8}px`;
    };
    place();
    addEventListener('resize', place);
    return () => removeEventListener('resize', place);
  }, []);

  useEffect(() => {
    searchRef.current?.focus();
    const down = (e: MouseEvent) => {
      const t = e.target as Element;
      if (ref.current?.contains(t) || t.closest?.('[data-nav-id="projects"], .aw-proj-menu, .nk-scrim')) return;
      p.onClose(false);
    };
    document.addEventListener('mousedown', down);
    return () => document.removeEventListener('mousedown', down);
  }, []);

  const nav = arrowNav(ref);
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); p.onClose(true); return; }
    if (e.key === 'Enter' && e.target === searchRef.current) {
      e.preventDefault();
      shown[0]?.onSelect();
      return;
    }
    // Home and End stay in the search field's text.
    if (e.target === searchRef.current && (e.key === 'Home' || e.key === 'End')) return;
    nav(e);
    if (e.defaultPrevented) e.stopPropagation();
  };

  return (
    <div ref={ref} role="dialog" aria-label="Projects" className="aw-proj-sheet" onKeyDown={keys}>
      <label className="aw-proj-sheet-search">
        <Search size={16} aria-hidden />
        <input ref={searchRef} data-nav type="text" aria-label="Search projects" placeholder="Search projects" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <div className="aw-proj-sheet-list">
        {shown.map((x) => (
          <ProjectRow key={x.project.id} project={x.project} selected={x.selected} online={x.online} editor={p.editor} fallbackColor={x.fallbackColor}
            count={x.count} busy={x.busy} className={navCls} onSelect={x.onSelect} />
        ))}
        {shown.length === 0 && <p className="aw-tree-empty">No projects match.</p>}
      </div>
      {p.onNew && (
        <button type="button" data-nav data-nav-id="new-project" aria-haspopup="dialog" aria-expanded={p.newOpen} onClick={p.onNew} className="aw-nav-row aw-proj-sheet-new">
          <Plus size={16} aria-hidden /><span className="aw-nav-label">New project</span>
        </button>
      )}
    </div>
  );
}
