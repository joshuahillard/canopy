import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { Menu, type MenuEntry } from '../ui/Menu';

export const NONE = '__none';

/** Columns row with a fade and a scroll button on each clipped edge. */
export function ColumnScroll({ reduced, children, onDragLeave }: { reduced: boolean; children: ReactNode; onDragLeave: (e: DragEvent<HTMLDivElement>) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });
  useEffect(() => {
    const n = el.current;
    if (!n) return;
    const measure = () => {
      const left = n.scrollLeft > 2;
      const right = n.scrollLeft + n.clientWidth < n.scrollWidth - 2;
      setEdge((cur) => (cur.left === left && cur.right === right ? cur : { left, right }));
    };
    measure();
    n.addEventListener('scroll', measure, { passive: true });
    const ro = new ResizeObserver(measure);
    ro.observe(n);
    for (const c of n.children) ro.observe(c);
    const mo = new MutationObserver(() => { measure(); for (const c of n.children) ro.observe(c); });
    mo.observe(n, { childList: true });
    return () => { n.removeEventListener('scroll', measure); ro.disconnect(); mo.disconnect(); };
  }, []);
  const by = (dir: -1 | 1) => el.current?.scrollBy({ left: dir * Math.max(240, el.current.clientWidth * 0.6), behavior: reduced ? 'auto' : 'smooth' });
  return (
    <div className={`bd-scroll ${edge.left ? 'at-left' : ''} ${edge.right ? 'at-right' : ''}`}>
      <div ref={el} className={`bd-columns ${reduced ? 'is-still' : ''}`} onDragLeave={onDragLeave}>{children}</div>
      {edge.left && <button type="button" className="bd-scroll-btn is-left nk-icon-btn glass" aria-label="Scroll lists left" onClick={() => by(-1)}><ChevronLeft size={16} aria-hidden /></button>}
      {edge.right && <button type="button" className="bd-scroll-btn is-right nk-icon-btn glass" aria-label="Scroll lists right" onClick={() => by(1)}><ChevronRight size={16} aria-hidden /></button>}
    </div>
  );
}

export function FilterMenu({ label, value, options, onChange, none = 'Not linked', show = (o) => o }: { label: string; value: string; options: string[]; onChange: (v: string) => void; none?: string; show?: (o: string) => string }) {
  const entries: MenuEntry[] = [{ value: '', label: `All ${label.toLowerCase()}s` }, ...options.map((o) => ({ value: o, label: show(o) })), { value: NONE, label: none }];
  const shown = value === NONE ? none : value ? show(value) : label;
  return (
    <span className={`tb-chip ${value ? 'is-on' : ''}`}>
      <Menu label={`Filter by ${label.toLowerCase()}`} trigger={<span className="max-w-[160px] truncate">{shown}</span>} entries={entries} value={value} onSelect={onChange} width={220} className="tb-menu" />
      {value && <button type="button" className="tb-chip-x" aria-label={`Clear ${label.toLowerCase()} filter`} onClick={() => onChange('')}><X size={14} aria-hidden /></button>}
    </span>
  );
}

export function Empty({ icon, title, text, children }: { icon?: ReactNode; title: string; text: string; children?: ReactNode }) {
  return (
    <div className="bd-empty">
      {icon && <div className="bd-empty-icon">{icon}</div>}
      <h2>{title}</h2>
      <p>{text}</p>
      {children && <div className="mt-3 flex gap-2">{children}</div>}
    </div>
  );
}

export function Skeleton() {
  return (
    <div className="bd-columns bd-skeleton" aria-busy="true" aria-label="Loading board">
      {[3, 2, 4].map((n, i) => (
        <div key={i} className="bd-col">
          <div className="bd-col-head"><span className="bd-sk" style={{ width: 90 + i * 20, height: 14 }} /></div>
          <div className="bd-cards">{Array.from({ length: n }, (_, k) => <div key={k} className="bd-sk bd-sk-card" style={{ height: 44 + ((k + i) % 3) * 14 }} />)}</div>
        </div>
      ))}
    </div>
  );
}
