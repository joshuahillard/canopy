import { type CSSProperties, type ReactNode, useLayoutEffect, useRef, useState } from 'react';

// Loading placeholders sized like the widgets in ./BlockGraph.tsx, ./UsageCharts.tsx, ./MoreCharts.tsx
// and ./ToolCharts.tsx, so nothing moves when data lands. Styles in ./skeletonCss.ts.

function Root({ className, children, style }: { className: string; children: ReactNode; style?: CSSProperties }) {
  return (
    <div className={`dk ${className}`} role="status" aria-label="Loading" aria-busy="true" style={style}>
      <div aria-hidden>{children}</div>
    </div>
  );
}

/** Container width, tracked like the live graphs do. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return { ref, width };
}

/** Deterministic 0..1 per index, so bar heights hold still across renders. */
const vary = (i: number) => ((i * 7919 + 13) % 97) / 97;

const Foot = () => (
  <div className="dk-foot">
    <span className="dk-line" />
    <span className="dk-legend">
      <span className="dk-line" />
      {[0, 1, 2, 3, 4].map((l) => <i key={l} />)}
      <span className="dk-line" />
    </span>
  </div>
);

// ---- Block graph -----------------------------------------------------------

export function BlockGraphSkeleton({ weeks = 53, compact = false }: { weeks?: number; compact?: boolean }) {
  const { ref, width } = useWidth();
  const gutter = compact ? 0 : 28;
  const top = compact ? 0 : 17;
  const gap = compact ? 1 : 2;
  const step = (() => {
    if (width <= 0) return (compact ? 8 : 11) + gap;
    const cell = Math.floor((width - gutter) / weeks) - gap;
    return Math.max(compact ? 6 : 8, Math.min(compact ? 10 : 14, cell)) + gap;
  })();
  const cell = step - gap;
  const gridW = gutter + weeks * step - gap;
  const gridH = top + 7 * step - gap;
  const months = Array.from({ length: 12 }, (_, i) => gutter + Math.round((i * weeks) / 12) * step).filter((x) => x + 22 <= gridW);

  return (
    <div className="dk dk-bg" role="status" aria-label="Loading" aria-busy="true" ref={ref}>
      <div className="dk-bg-scroll" aria-hidden>
        <svg className="dk-svg" width={gridW} height={gridH}>
          {!compact && months.map((x) => <rect key={x} x={x} y={3} width={18} height={8} rx={2} />)}
          {!compact && [1, 3, 5].map((r) => <rect key={r} x={0} y={top + r * step + cell / 2 - 4} width={18} height={8} rx={2} />)}
          {Array.from({ length: weeks }, (_, w) =>
            Array.from({ length: 7 }, (_, r) => (
              <rect key={`${w}-${r}`} x={gutter + w * step} y={top + r * step} width={cell} height={cell} rx={cell >= 10 ? 2.5 : 2} />
            )),
          )}
        </svg>
      </div>
      <div aria-hidden><Foot /></div>
    </div>
  );
}

// ---- Bars ------------------------------------------------------------------

export function BarsSkeleton({ height = 220 }: { height?: number }) {
  return (
    <Root className="dk-bars" style={{ height }}>
      <div className="dk-bars-y">{[0, 1, 2, 3, 4].map((i) => <span key={i} className="dk-line" />)}</div>
      <div className="dk-bars-plot">
        {Array.from({ length: 30 }, (_, i) => <span key={i} className="dk-shape" style={{ height: `${18 + vary(i) * 64}%` }} />)}
      </div>
      <div className="dk-bars-x">{[0, 1, 2, 3, 4, 5].map((i) => <span key={i} className="dk-line" />)}</div>
    </Root>
  );
}

// ---- Rows ------------------------------------------------------------------

/** `twoLine` matches the two-line rows of Most expensive chats. */
export function RowsSkeleton({ rows = 6, twoLine = false }: { rows?: number; twoLine?: boolean }) {
  return (
    <Root className={twoLine ? 'dk-rows dk-rows-two' : 'dk-rows'}>
      {Array.from({ length: rows }, (_, i) => (
        <div className="dk-row" key={i}>
          <span className="dk-line" style={{ width: `${48 + vary(i) * 40}%` }} />
          <span className="dk-share"><i style={{ width: `${100 - i * (70 / Math.max(1, rows - 1))}%` }} /></span>
          <span className="dk-line dk-n" />
          <span className="dk-line dk-n" />
        </div>
      ))}
    </Root>
  );
}

// ---- Tile ------------------------------------------------------------------

export function TileSkeleton() {
  return (
    <Root className="dk-tile">
      <span className="dk-shape dk-tile-num" />
      <span className="dk-line dk-tile-ctx" />
    </Root>
  );
}

// ---- Hour heatmap ----------------------------------------------------------

export function HeatmapSkeleton() {
  const { ref, width } = useWidth();
  const gutter = 30, top = 16, gap = 2;
  const cell = width > 0 ? Math.max(10, Math.min(22, Math.floor((width - gutter) / 24) - gap)) : 12;
  const step = cell + gap;
  const gridW = gutter + 24 * step - gap;
  const gridH = top + 7 * step - gap;
  return (
    <div className="dk dk-heat" role="status" aria-label="Loading" aria-busy="true" ref={ref}>
      <svg className="dk-svg" width={gridW} height={gridH} aria-hidden>
        {[0, 3, 6, 9, 12, 15, 18, 21].map((h) => <rect key={`h-${h}`} x={gutter + h * step} y={3} width={14} height={8} rx={2} />)}
        {Array.from({ length: 7 }, (_, r) => <rect key={`d-${r}`} x={0} y={top + r * step + cell / 2 - 4} width={20} height={8} rx={2} />)}
        {Array.from({ length: 7 }, (_, r) =>
          Array.from({ length: 24 }, (_, c) => (
            <rect key={`${r}-${c}`} x={gutter + c * step} y={top + r * step} width={cell} height={cell} rx={cell >= 14 ? 3 : 2} />
          )),
        )}
      </svg>
      <div aria-hidden><Foot /></div>
    </div>
  );
}
