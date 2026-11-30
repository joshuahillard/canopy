import { type KeyboardEvent, type ReactNode, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';

export type BlockGraphProps = {
  /** Day 'YYYY-MM-DD' -> value. Missing days count as 0. */
  values: Record<string, number>;
  /** Last day shown, 'YYYY-MM-DD'. */
  end: string;
  weeks?: number;
  /** CSS color for the scale. */
  color?: string;
  format: (v: number) => string;
  detail?: (day: string) => ReactNode;
  /** Accessible name of the graph. */
  label: string;
  compact?: boolean;
  summary?: ReactNode;
  onSelect?: (day: string) => void;
};

const DAY_MS = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DEFAULT_COLOR = 'var(--done)';

const parseDay = (s: string): Date => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const pad2 = (n: number) => String(n).padStart(2, '0');
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

/** 'Sat, Nov 1' */
export const fmtDay = (day: string) => {
  const d = parseDay(day);
  return `${WEEKDAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
};

/** Thresholds for levels 1..4 from the quartiles of the nonzero values. */
function thresholds(values: Record<string, number>): number[] {
  const nz = Object.values(values).filter((v) => v > 0).sort((a, b) => a - b);
  if (nz.length === 0) return [1, 2, 3, 4];
  const q = (p: number) => nz[Math.min(nz.length - 1, Math.floor(p * nz.length))];
  return [nz[0], q(0.25), q(0.5), q(0.75)];
}
const levelOf = (v: number, t: number[]) => (v <= 0 ? 0 : v >= t[3] ? 4 : v >= t[2] ? 3 : v >= t[1] ? 2 : 1);

const shade = (color: string, level: number) =>
  level === 0
    ? 'color-mix(in srgb, var(--text-3) 14%, transparent)'
    : `color-mix(in srgb, ${color} ${[0, 32, 55, 78, 100][level]}%, var(--raised))`;

/**
 * Grid geometry shared by the graph and its skeleton. The compact grid fills the row width with
 * square cells (fractional step, no cap); the full grid keeps whole-pixel cells capped at 14.
 */
export function blockStep(width: number, weeks: number, compact: boolean) {
  const gutter = compact ? 0 : 28;
  const top = compact ? 0 : 17;
  const gap = compact ? 1 : 2;
  const min = compact ? 6 : 8;
  let step: number;
  if (width <= 0) step = (compact ? 8 : 11) + gap;
  else if (compact) step = Math.max(min + gap, (width - gutter + gap) / weeks);
  else step = Math.max(min, Math.min(14, Math.floor((width - gutter) / weeks) - gap)) + gap;
  return { gutter, top, gap, step, cell: step - gap, gridW: gutter + weeks * step - gap, gridH: top + 7 * step - gap };
}

type Tip = { day: string; x: number; y: number };

export function BlockGraph({
  values, end, weeks = 53, color = DEFAULT_COLOR, format, detail, label, compact = false, summary, onSelect,
}: BlockGraphProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(0);
  const [tip, setTip] = useState<Tip | null>(null);
  const [active, setActive] = useState<string>(end);
  const [focused, setFocused] = useState(false);

  // Grid geometry: first column is the Sunday that starts the week (weeks - 1) weeks before the week of `end`.
  const endDate = useMemo(() => parseDay(end), [end]);
  const start = useMemo(() => addDays(endDate, -endDate.getDay() - (weeks - 1) * 7), [endDate, weeks]);
  const endMs = endDate.getTime();
  const t = useMemo(() => thresholds(values), [values]);

  const { gutter, top, gap, step, cell, gridW, gridH } = blockStep(width, weeks, compact);

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // Anchor to the newest week when the grid does not fit.
  useEffect(() => {
    const s = scrollRef.current;
    if (s && gridW > width) s.scrollLeft = s.scrollWidth;
  }, [gridW, width]);

  const columns = useMemo(() => {
    const out: { x: number; days: { day: string; row: number; ms: number }[] }[] = [];
    for (let w = 0; w < weeks; w++) {
      const days: { day: string; row: number; ms: number }[] = [];
      for (let r = 0; r < 7; r++) {
        const d = addDays(start, w * 7 + r);
        if (d.getTime() > endMs) break;
        days.push({ day: dayKey(d), row: r, ms: d.getTime() });
      }
      out.push({ x: gutter + w * step, days });
    }
    return out;
  }, [start, weeks, endMs, gutter, step]);

  const months = useMemo(() => {
    // A month label sits on the column holding its 1st day. The partial first month gets a
    // label only when the next month starts at least 3 columns later.
    const firsts = columns.map((c) => c.days.map((d) => parseDay(d.day)).find((d) => d.getDate() === 1));
    const out: { x: number; text: string }[] = [];
    columns.forEach((c, i) => {
      const first = firsts[i];
      if (first && c.x + 22 <= gridW) out.push({ x: c.x, text: MONTHS[first.getMonth()] });
      else if (i === 0 && c.days.length && firsts.findIndex(Boolean) >= 3) out.push({ x: c.x, text: MONTHS[parseDay(c.days[0].day).getMonth()] });
    });
    return out;
  }, [columns, gridW]);

  const showTip = (day: string, el: Element) => {
    const w = wrapRef.current;
    if (!w) return;
    const r = el.getBoundingClientRect(), wr = w.getBoundingClientRect();
    setTip({ day, x: r.left - wr.left + r.width / 2, y: r.top - wr.top });
  };
  const hideTip = () => setTip(null);

  const uid = useId();
  const cellId = (day: string) => `dg${uid.replace(/:/g, '')}-${day}`;

  // Show the tooltip for the active day while the grid has focus.
  useEffect(() => {
    if (!focused) return;
    const el = svgRef.current?.querySelector(`[data-day="${active}"]`);
    if (el) {
      // Scroll the grid sideways only; scrollIntoView would also move the page.
      const s = scrollRef.current, r = el.getBoundingClientRect();
      if (s) {
        const sr = s.getBoundingClientRect();
        if (r.left < sr.left) s.scrollLeft -= sr.left - r.left + 4;
        else if (r.right > sr.right) s.scrollLeft += r.right - sr.right + 4;
      }
      showTip(active, el);
    }
  }, [active, focused]);

  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    const d = parseDay(active);
    const move = (n: number) => {
      const next = addDays(d, n);
      if (next.getTime() < start.getTime() || next.getTime() > endMs) return;
      setActive(dayKey(next));
    };
    switch (e.key) {
      case 'ArrowLeft': move(-7); break;
      case 'ArrowRight': move(7); break;
      case 'ArrowUp': move(-1); break;
      case 'ArrowDown': move(1); break;
      case 'Home': setActive(dayKey(start)); break;
      case 'End': setActive(end); break;
      case 'Enter': case ' ': onSelect?.(active); break;
      default: return;
    }
    e.preventDefault();
  };

  const tipValue = tip ? values[tip.day] ?? 0 : 0;
  const tipLeft = tip ? Math.max(70, Math.min(width - 70, tip.x)) : 0;

  return (
    <div className="dg-bg" ref={wrapRef}>
      <div className="dg-bg-scroll" ref={scrollRef}>
        <svg
          ref={svgRef}
          className="dg-bg-svg"
          width={gridW}
          height={gridH}
          role="grid"
          aria-label={label}
          aria-activedescendant={focused ? cellId(active) : undefined}
          tabIndex={0}
          onKeyDown={onKey}
          onFocus={() => setFocused(true)}
          onBlur={() => { setFocused(false); hideTip(); }}
          onMouseLeave={() => { if (!focused) hideTip(); }}
          onClick={(e) => { const d = (e.target as Element).getAttribute?.('data-day'); if (d) { setActive(d); onSelect?.(d); } }}
        >
          {!compact && months.map((m) => (
            <text key={`${m.text}-${m.x}`} x={m.x} y={11} fill="var(--text-3)" style={{ fontSize: "var(--fs-quiet)" }}>{m.text}</text>
          ))}
          {!compact && [1, 3, 5].map((r) => (
            <text key={r} x={0} y={top + r * step + cell / 2 + 4} fill="var(--text-3)" style={{ fontSize: "var(--fs-quiet)" }}>{WEEKDAYS[r]}</text>
          ))}
          {columns.map((c, w) => (
            <g key={w} role="row">
              {c.days.map(({ day, row }) => {
                const v = values[day] ?? 0;
                const isActive = focused && day === active;
                return (
                  <rect
                    key={day}
                    id={cellId(day)}
                    data-day={day}
                    className={`dg-bg-cell${isActive ? ' dg-bg-cursor' : ''}`}
                    role="gridcell"
                    aria-label={`${fmtDay(day)}: ${format(v)}`}
                    x={c.x}
                    y={top + row * step}
                    width={cell}
                    height={cell}
                    rx={cell >= 10 ? 2.5 : 2}
                    fill={shade(color, levelOf(v, t))}
                    stroke={isActive ? 'var(--focus-ring)' : undefined}
                    strokeWidth={isActive ? 1.5 : undefined}
                    onMouseEnter={(e) => showTip(day, e.currentTarget)}
                  />
                );
              })}
            </g>
          ))}
        </svg>
      </div>
      <div className="dg-bg-foot">
        <div className="dg-bg-summary">{summary}</div>
        {!compact && <div className="dg-bg-legend" aria-hidden>
          <span>Less</span>
          {[0, 1, 2, 3, 4].map((l) => <i key={l} style={{ background: shade(color, l) }} />)}
          <span>More</span>
        </div>}
      </div>
      {tip && (
        <div className={`dg-tip${tip.y < 48 ? ' dg-tip-below' : ''}`} role="tooltip" style={{ left: tipLeft, top: tip.y < 48 ? tip.y + cell : tip.y }}>
          <b>{format(tipValue)}</b> <span className="dg-tip-date">{fmtDay(tip.day)}</span>
          {detail && <div className="dg-tip-detail">{detail(tip.day)}</div>}
        </div>
      )}
    </div>
  );
}
