import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { WINDOW_MIN, windowRows } from './chatWindow';

/** A chat list that mounts only the rows near the scroll position once it holds WINDOW_MIN rows or more.
 *  Spacers stand in for the rest; row heights are measured as they mount. `heights` is shared by every list in the nav. */
export function WindowedRows<T extends { key: string }>({ rows, forced, heights, render, className }: {
  rows: T[]; forced: ReadonlySet<string>; heights: Map<string, number>; render: (row: T) => ReactNode; className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, height: 800 });
  const [, setMeasured] = useState(0);
  const windowed = rows.length >= WINDOW_MIN;
  const scroller = () => box.current?.closest<HTMLElement>('.aw-nav-scroll') ?? null;
  const sync = () => {
    const sc = scroller();
    if (!sc || !box.current) return;
    const top = Math.max(0, sc.getBoundingClientRect().top - box.current.getBoundingClientRect().top);
    setView((v) => (Math.abs(v.top - top) < 24 && v.height === sc.clientHeight ? v : { top, height: sc.clientHeight }));
  };
  useLayoutEffect(() => {
    const sc = scroller();
    if (!windowed || !sc) return;
    sc.addEventListener('scroll', sync, { passive: true });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(sync);
    ro?.observe(sc);
    sync();
    return () => { sc.removeEventListener('scroll', sync); ro?.disconnect(); };
  }, [windowed]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    if (!windowed || !box.current) return;
    const gap = parseFloat(getComputedStyle(box.current).rowGap) || 0;
    let changed = false;
    for (const el of box.current.querySelectorAll<HTMLElement>('[data-row]')) {
      const stride = el.getBoundingClientRect().height + gap;
      const key = el.dataset.row!;
      if (Math.abs((heights.get(key) ?? 0) - stride) > 0.5) { heights.set(key, stride); changed = true; }
    }
    if (changed) setMeasured((n) => n + 1);
    sync();
  });

  if (!windowed) return <div ref={box} className={className}>{rows.map((r) => render(r))}</div>;
  const keys = rows.map((r) => r.key);
  const span = windowRows({ keys, heights, top: view.top, height: view.height, forced });
  const last = span.indices[span.indices.length - 1];
  const tail = last === undefined ? 0 : span.offsets[keys.length] - span.offsets[last + 1];
  return (
    <div ref={box} className={className}>
      {span.indices.map((k, n) => {
        const gap = span.offsets[k] - span.offsets[n ? span.indices[n - 1] + 1 : 0];
        return (
          <Fragment key={keys[k]}>
            {gap > 0 && <div aria-hidden style={{ height: gap }} />}
            {render(rows[k])}
          </Fragment>
        );
      })}
      {tail > 0 && <div aria-hidden style={{ height: tail }} />}
    </div>
  );
}
