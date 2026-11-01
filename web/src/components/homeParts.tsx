import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { ThinBars } from '../Charts';

export interface Metrics {
  agentsWorking: number; waitingOnYou: number;
  tokensToday: { byModel: Record<string, number>; total: number };
  costToday: number; chatsFinished: number; chatsFailed: number; medianFirstReplyMs: number;
  activity: { t: number; byHost: Record<string, number> }[];
  changes: { text: string; value?: number }[];
}
export interface Pull {
  repo: string; number: number; title: string; state: string; isDraft: boolean; url: string; branch: string;
  checks: { passed: number; total: number }; additions: number; deletions: number; reviewRequested: boolean; updatedAt: string;
}

/** Polls a JSON route; keeps the last good value on any failure (404, 503, network). */
export function usePoll<T>(url: string, everyMs: number, expect?: string[]): T | null {
  const [data, setData] = useState<T | null>(null);
  useEffect(() => {
    let alive = true;
    const run = async () => {
      try {
        const r = await fetch(url);
        if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return;
        const j = (await r.json()) as T;
        if (!j || typeof j !== 'object' || (expect && !expect.every((k) => k in j))) return;
        if (alive) setData(j);
      } catch { /* keep last value */ }
    };
    run();
    const id = setInterval(run, everyMs);
    return () => { alive = false; clearInterval(id); };
  }, [url, everyMs, expect]);
  return data;
}

/** Rolling in-memory history: one sample per new poll object, last `max` kept. */
export function useHistory(src: object | null, value: number | null, max = 60): number[] {
  const [h, setH] = useState<number[]>([]);
  useEffect(() => {
    if (src == null || value == null) return;
    setH((p) => [...p, value].slice(-max));
  }, [src]); // eslint-disable-line react-hooks/exhaustive-deps
  return h;
}

/** Eases between values over ~600 ms with an ease-out curve; jumps when reduced motion is on. */
export function useAnimatedNumber(target: number | null): number | null {
  const reduce = useReducedMotion();
  const [val, setVal] = useState<number | null>(target);
  const from = useRef<number>(target ?? 0);
  useEffect(() => {
    if (target == null) { setVal(null); return; }
    if (reduce) { from.current = target; setVal(target); return; }
    const start = from.current, t0 = performance.now(), dur = 600;
    let raf = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - p, 4);
      const v = start + (target - start) * e;
      from.current = v; setVal(v);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, reduce]);
  return val;
}

export const fmtTokens = (n: number) =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K` : String(Math.round(n));
export const fmtCost = (n: number) => `$${n.toFixed(2)}`;
export const fmtSecs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

const MODELS = [
  { key: 'opus', name: 'Opus', color: 'var(--model-opus, var(--working))' },
  { key: 'sonnet', name: 'Sonnet', color: 'var(--model-sonnet, var(--working))' },
  { key: 'haiku', name: 'Haiku', color: 'var(--model-haiku, var(--done))' },
  { key: 'codex', name: 'Codex', color: 'var(--model-codex, var(--waiting))' },
];
const modelOf = (id: string) => MODELS.find((m) => id.toLowerCase().includes(m.key));

export function TokenBar({ byModel }: { byModel: Record<string, number> }) {
  const sums = MODELS.map((m) => ({
    ...m,
    n: Object.entries(byModel).filter(([id]) => modelOf(id) === m).reduce((a, [, v]) => a + v, 0),
  }));
  const total = sums.reduce((a, s) => a + s.n, 0);
  return (
    <div className="hm-spark" style={{ width: 150 }} aria-hidden>
      <div style={{ display: 'flex', gap: 2, height: 8 }}>
        {total === 0
          ? <div style={{ flex: 1, background: 'var(--border)', borderRadius: 4 }} />
          : sums.filter((s) => s.n > 0).map((s) => (
              <div key={s.key} style={{ flex: s.n, background: s.color, borderRadius: 4, minWidth: 4 }} />
            ))}
      </div>
      <div className="hm-legend" style={{ marginTop: 8 }}>
        {sums.map((s) => <span key={s.key}><i className="hm-dot" style={{ background: s.color }} />{s.name}</span>)}
      </div>
    </div>
  );
}

/** Thin bars with rounded tops. */
export function MiniBars({ values, color, width = 96, height = 44 }: { values: number[]; color: string; width?: number; height?: number }) {
  return <ThinBars values={values} color={color} width={width} height={height} />;
}

const stateColor = (p: Pull) =>
  p.isDraft ? 'var(--idle)' : p.state === 'merged' ? 'var(--done)' : p.reviewRequested ? 'var(--waiting)' : 'var(--working)';
const stateText = (p: Pull) =>
  p.isDraft ? 'draft' : p.state === 'merged' ? 'merged' : p.reviewRequested ? 'review requested' : p.state;

export function PullList({ pulls }: { pulls: Pull[] }) {
  if (pulls.length === 0) return <p className="hm-empty">No pull requests</p>;
  return (
    <div>
      {pulls.slice(0, 6).map((p) => (
        <a key={`${p.repo}#${p.number}`} className="hm-row" href={p.url} target="_blank" rel="noopener noreferrer">
          <i className="hm-dot" style={{ background: stateColor(p) }} aria-hidden />
          <span style={{ minWidth: 0 }}><b>{p.repo.split('/').pop()} #{p.number}</b><small>{p.title}</small></span>
          <span className="hm-row-r">{stateText(p)}{p.checks.total > 0 && <small style={{ textAlign: 'right' }}>checks {p.checks.passed} of {p.checks.total}</small>}</span>
        </a>
      ))}
    </div>
  );
}

export function Changes({ changes }: { changes: { text: string; value?: number }[] }) {
  if (changes.length === 0) return <p className="hm-empty">Nothing new yet</p>;
  return (
    <div>
      {changes.slice(0, 6).map((c, i) => (
        <div key={i} className="hm-change">
          <i className="hm-dot" style={{ background: c.value === 0 ? 'var(--done)' : /fail/i.test(c.text) ? 'var(--waiting)' : /down|less|fewer/i.test(c.text) ? 'var(--working)' : 'var(--done)' }} aria-hidden />
          <span>{c.text}</span>
        </div>
      ))}
    </div>
  );
}
