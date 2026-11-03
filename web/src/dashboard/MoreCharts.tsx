import { type KeyboardEvent, type ReactNode, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { fmtCost, fmtTokens } from '../components/homeParts';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const ACCENT = 'var(--done)';

/** 0 -> '12 AM', 13 -> '1 PM'. */
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`;
const hourTick = (h: number) => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? 'a' : 'p'}`;

/** Same 5-step scale as BlockGraph: level 0 is a neutral well, 1..4 mix the accent into the tile. */
const shade = (level: number) =>
  level === 0
    ? 'color-mix(in srgb, var(--text-3) 14%, transparent)'
    : `color-mix(in srgb, ${ACCENT} ${[0, 32, 55, 78, 100][level]}%, var(--raised))`;

function thresholds(values: number[]): number[] {
  const nz = values.filter((v) => v > 0).sort((a, b) => a - b);
  if (nz.length === 0) return [1, 2, 3, 4];
  const q = (p: number) => nz[Math.min(nz.length - 1, Math.floor(p * nz.length))];
  return [nz[0], q(0.25), q(0.5), q(0.75)];
}
const levelOf = (v: number, t: number[]) => (v <= 0 ? 0 : v >= t[3] ? 4 : v >= t[2] ? 3 : v >= t[1] ? 2 : 1);

// ---- Hour heatmap ----------------------------------------------------------

export type HourHeatmapProps = {
  /** cells[weekday][hour], weekday 0 = Sunday, hour in local time. */
  cells: number[][];
  format: (v: number) => string;
  label?: string;
  summary?: ReactNode;
};

type Pos = { r: number; c: number };

export function HourHeatmap({ cells, format, label = 'Activity by weekday and hour', summary }: HourHeatmapProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [width, setWidth] = useState(0);
  const [tip, setTip] = useState<(Pos & { x: number; y: number }) | null>(null);
  const [active, setActive] = useState<Pos>({ r: 0, c: 0 });
  const [focused, setFocused] = useState(false);

  const gutter = 30;
  const top = 16;
  const gap = 2;
  const cell = width > 0 ? Math.max(10, Math.min(22, Math.floor((width - gutter) / 24) - gap)) : 12;
  const step = cell + gap;
  const gridW = gutter + 24 * step - gap;
  const gridH = top + 7 * step - gap;

  const t = useMemo(() => thresholds(cells.flat()), [cells]);
  const value = (p: Pos) => cells[p.r]?.[p.c] ?? 0;
  const name = (p: Pos) => `${WEEKDAYS[p.r]} ${hourLabel(p.c)}: ${format(value(p))}`;

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const uid = useId().replace(/:/g, '');
  const cellId = (p: Pos) => `dm${uid}-${p.r}-${p.c}`;

  const showTip = (p: Pos, el: Element) => {
    const w = wrapRef.current;
    if (!w) return;
    const r = el.getBoundingClientRect(), wr = w.getBoundingClientRect();
    setTip({ ...p, x: r.left - wr.left + r.width / 2, y: r.top - wr.top });
  };

  useEffect(() => {
    if (!focused) return;
    const el = svgRef.current?.querySelector(`#${cellId(active)}`);
    if (el) showTip(active, el);
  }, [active, focused]);

  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    const { r, c } = active;
    switch (e.key) {
      case 'ArrowLeft': if (c > 0) setActive({ r, c: c - 1 }); break;
      case 'ArrowRight': if (c < 23) setActive({ r, c: c + 1 }); break;
      case 'ArrowUp': if (r > 0) setActive({ r: r - 1, c }); break;
      case 'ArrowDown': if (r < 6) setActive({ r: r + 1, c }); break;
      case 'Home': setActive({ r, c: 0 }); break;
      case 'End': setActive({ r, c: 23 }); break;
      default: return;
    }
    e.preventDefault();
  };

  const tipLeft = tip ? Math.max(70, Math.min(width - 70, tip.x)) : 0;

  return (
    <div className="dm-heat" ref={wrapRef}>
      <svg
        ref={svgRef}
        className="dm-heat-svg"
        width={gridW}
        height={gridH}
        role="grid"
        aria-label={label}
        aria-activedescendant={focused ? cellId(active) : undefined}
        tabIndex={0}
        onKeyDown={onKey}
        onFocus={() => setFocused(true)}
        onBlur={() => { setFocused(false); setTip(null); }}
        onMouseLeave={() => { if (!focused) setTip(null); }}
      >
        {[0, 3, 6, 9, 12, 15, 18, 21].map((h) => (
          <text key={h} x={gutter + h * step} y={11} fill="var(--text-3)" fontSize={11}>{hourTick(h)}</text>
        ))}
        {WEEKDAYS.map((d, r) => (
          <text key={d} x={0} y={top + r * step + cell / 2 + 4} fill="var(--text-3)" fontSize={11}>{d}</text>
        ))}
        {WEEKDAYS.map((_, r) => (
          <g key={r} role="row">
            {Array.from({ length: 24 }, (_, c) => {
              const p = { r, c };
              const isActive = focused && active.r === r && active.c === c;
              return (
                <rect
                  key={c}
                  id={cellId(p)}
                  className={`dm-heat-cell${isActive ? ' dm-heat-cursor' : ''}`}
                  role="gridcell"
                  aria-label={name(p)}
                  x={gutter + c * step}
                  y={top + r * step}
                  width={cell}
                  height={cell}
                  rx={cell >= 14 ? 3 : 2}
                  fill={shade(levelOf(value(p), t))}
                  stroke={isActive ? 'var(--focus-ring)' : undefined}
                  strokeWidth={isActive ? 1.5 : undefined}
                  onMouseEnter={(e) => showTip(p, e.currentTarget)}
                />
              );
            })}
          </g>
        ))}
      </svg>
      <div className="dm-heat-foot">
        <div className="dm-heat-summary">{summary}</div>
        <div className="dm-heat-legend" aria-hidden>
          <span>Less</span>
          {[0, 1, 2, 3, 4].map((l) => <i key={l} style={{ background: shade(l) }} />)}
          <span>More</span>
        </div>
      </div>
      {tip && (
        <div className="dg-tip" role="tooltip" style={{ left: tipLeft, top: tip.y }}>
          <b>{format(value(tip))}</b> <span className="dg-tip-date">{WEEKDAYS[tip.r]} {hourLabel(tip.c)}</span>
        </div>
      )}
    </div>
  );
}

// ---- Top chats -------------------------------------------------------------

export type TokenKinds = { input: number; output: number; cacheWrite: number; cacheRead: number };
export type ChatRow = {
  id: string;
  title: string;
  folder: string;
  /** Content project; shown under the chat instead of the folder when set. */
  project?: string;
  engine: 'claude' | 'codex';
  tokens: number;
  cost: number;
  /** Last local day with activity, 'YYYY-MM-DD'. */
  lastDay: string;
  openable?: boolean;
  /** Tokens by kind, when the data carries the split. */
  kinds?: TokenKinds;
};

const folderTail = (path: string) => path.replace(/[\\/]+$/, '').split(/[\\/]+/).filter(Boolean).slice(-2).join('/');

export function TopChats({ rows, onOpen }: { rows: ChatRow[]; onOpen?: (id: string) => void }) {
  if (!rows.length) return <div className="dg-empty">No chats yet</div>;
  const max = Math.max(...rows.map((r) => r.cost), 0);
  return (
    <ol className="dm-chats" aria-label="Most expensive chats, cost bars">
      {rows.map((r, i) => {
        const sub = r.engine === 'codex' && r.cost === 0;
        const cost = sub ? 'subscription' : fmtCost(r.cost);
        const tokens = r.kinds
          ? `${fmtTokens(r.kinds.input)} input, ${fmtTokens(r.kinds.output)} output, ${fmtTokens(r.kinds.cacheWrite)} cache write, ${fmtTokens(r.kinds.cacheRead)} cache read`
          : `${fmtTokens(r.tokens)} tokens, excl. cache reads`;
        const aria = `${i + 1}. ${r.title}, ${r.engine}, ${cost}, ${tokens}`;
        const body = (
          <>
            <span className="dm-chat-bar">
              <i style={{ width: `${max > 0 ? Math.max(2, (r.cost / max) * 100) : 0}%` }} />
              <span className="dm-chat-title">{r.title}</span>
            </span>
            <span className="dm-chat-n">{cost}</span>
            <span className="dm-chat-sub">
              <span className="dm-chat-engine">{r.engine}</span>
              <span className="dm-chat-folder">{r.project || folderTail(r.folder)}</span>
            </span>
          </>
        );
        return (
          <li key={r.id} className="dm-chat">
            {onOpen && r.openable
              ? <button type="button" className="dm-chat-row dm-chat-btn" onClick={() => onOpen(r.id)} title={`Open: ${aria}`}>{body}</button>
              : <div className="dm-chat-row" title={aria}>{body}</div>}
          </li>
        );
      })}
    </ol>
  );
}

// ---- Month forecast --------------------------------------------------------

export type MonthForecastProps = {
  spent: number;
  projected: number;
  budget?: number | null;
  daysElapsed: number;
  daysInMonth: number;
  /** Daily cost for each elapsed day of the month, oldest first. */
  series: number[];
};

function CumulativeSpark({ series, daysInMonth, label }: { series: number[]; daysInMonth: number; label: string }) {
  const H = 28, W = 100;
  const cum: number[] = [];
  series.reduce((a, v) => { cum.push(a + v); return a + v; }, 0);
  if (!cum.length) return null;
  const max = cum[cum.length - 1] || 1;
  const n = Math.max(daysInMonth, cum.length);
  const x = (i: number) => (n === 1 ? 0 : (i / (n - 1)) * W);
  const y = (v: number) => H - 1 - (v / max) * (H - 2);
  const pts = cum.map((v, i) => `${x(i).toFixed(2)},${y(v).toFixed(2)}`).join(' ');
  const last = cum.length - 1;
  return (
    <svg className="dm-fc-spark" role="img" aria-label={label} width="100%" height={H} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
      <polyline points={`0,${H} ${pts} ${x(last).toFixed(2)},${H}`} fill="var(--accent-text)" opacity={0.12} stroke="none" />
      <polyline points={pts} fill="none" stroke="var(--accent-text)" strokeWidth={1.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

export function MonthForecast({ spent, projected, budget = null, daysElapsed, daysInMonth, series }: MonthForecastProps) {
  const hasBudget = budget != null && budget > 0;
  const over = hasBudget && projected > budget;
  const scale = Math.max(spent, projected, hasBudget ? budget : 0) || 1;
  const pct = (v: number) => `${Math.max(0, Math.min(100, (v / scale) * 100))}%`;
  const aria = `Spent ${fmtCost(spent)} after ${daysElapsed} of ${daysInMonth} days, projected ${fmtCost(projected)} by month end${hasBudget ? `, budget ${fmtCost(budget)}${over ? ', over budget' : ''}` : ''}`;
  return (
    <div className="dm-fc" role="group" aria-label={aria}>
      <div className="hm-num">{fmtCost(spent)}</div>
      <p className="hm-context">Spent this month, day {daysElapsed} of {daysInMonth}</p>
      <div className="dm-fc-track" aria-hidden>
        <i className="dm-fc-proj" style={{ width: pct(projected) }} />
        <i className="dm-fc-spent" style={{ width: pct(spent) }} />
        {hasBudget && <i className="dm-fc-budget" style={{ left: pct(budget) }} />}
      </div>
      <div className="dm-fc-legend" aria-hidden>
        <span><i className="dm-fc-k-spent" />Spent</span>
        <span><i className="dm-fc-k-proj" />Projected</span>
        {hasBudget && <span><i className="dm-fc-k-budget" />Budget {fmtCost(budget)}</span>}
      </div>
      <p className={`dm-fc-line${over ? ' is-over' : ''}`}>
        {over
          ? `Projected ${fmtCost(projected)} by month end, ${fmtCost(projected - budget)} over budget`
          : `Projected ${fmtCost(projected)} by month end`}
      </p>
      {series.length >= 5 && <CumulativeSpark series={series} daysInMonth={daysInMonth} label={`Cumulative cost over ${series.length} days`} />}
    </div>
  );
}

// ---- Dev preview -----------------------------------------------------------

/** Deterministic PRNG so the preview screenshots the same every time. */
function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const fmtMinutes = (m: number) => (m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h ${String(Math.round(m % 60)).padStart(2, '0')} min`);

export function MorePreview() {
  const rnd = mulberry32(7);
  const cells = Array.from({ length: 7 }, (_, d) =>
    Array.from({ length: 24 }, (_, h) => {
      const work = h >= 9 && h <= 23 && d >= 1 && d <= 5 ? 1 : h >= 12 && h <= 22 ? 0.6 : 0.08;
      return rnd() < work ? Math.round(rnd() * 180 * work) : 0;
    }));
  const chats: ChatRow[] = [
    { id: 'a', title: 'Canopy dashboard: usage tiles and block graph', folder: '~/code/app-dash', engine: 'claude', tokens: 4_120_000, cost: 38.4, lastDay: '2026-11-02', openable: true },
    { id: 'b', title: 'Grok review fixes for the resume path', folder: '~/code/app', engine: 'claude', tokens: 2_310_000, cost: 21.9, lastDay: '2026-11-01', openable: true },
    { id: 'c', title: 'Trade engine health watcher', folder: '~/code/api', engine: 'codex', tokens: 1_870_000, cost: 12.2, lastDay: '2026-10-31' },
    { id: 'd', title: 'Astra tree renderer candidate', folder: '~/code/app-dash', engine: 'claude', tokens: 940_000, cost: 9.75, lastDay: '2026-10-30', openable: true },
    { id: 'e', title: 'Layout presets', folder: '~/code/app', engine: 'codex', tokens: 410_000, cost: 3.1, lastDay: '2026-10-29' },
  ];
  const series = Array.from({ length: 2 }, () => 8 + rnd() * 30);
  const spent = series.reduce((a, b) => a + b, 0);
  const projected = (spent / series.length) * 30;
  const onOpen = (id: string) => console.log('open', id);
  return (
    <div style={{ display: 'grid', gap: 16, maxWidth: 720, padding: 16 }}>
      <div className="hm-tile">
        <p className="hm-label">Activity by hour</p>
        <HourHeatmap cells={cells} format={fmtMinutes} summary="Busiest: Tue 2 PM" />
      </div>
      <div className="hm-tile">
        <p className="hm-label">Top chats</p>
        <TopChats rows={chats} onOpen={onOpen} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <div className="hm-tile">
          <p className="hm-label">This month</p>
          <MonthForecast spent={spent} projected={projected} budget={400} daysElapsed={series.length} daysInMonth={30} series={series} />
        </div>
        <div className="hm-tile">
          <p className="hm-label">This month, no budget</p>
          <MonthForecast spent={spent} projected={projected} daysElapsed={series.length} daysInMonth={30} series={series} />
        </div>
      </div>
    </div>
  );
}
