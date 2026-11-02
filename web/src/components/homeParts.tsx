import { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from 'motion/react';
import { Activity, GitPullRequest } from 'lucide-react';
import type { SessionStatus } from '../../../shared/types';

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

const DAY = 86400000;
const dayStart = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
export function ago(last: number, now: number): string {
  const s = Math.max(0, now - last) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (dayStart(last) === dayStart(now) || s < DAY / 1000) return `${Math.floor(s / 3600)}h`;
  if (dayStart(last) === dayStart(now) - DAY) return 'Yesterday';
  return new Date(last).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

const MODELS = [
  { key: 'opus', name: 'Opus', color: 'var(--model-opus, var(--working))' },
  { key: 'sonnet', name: 'Sonnet', color: 'var(--model-sonnet, var(--working))' },
  { key: 'haiku', name: 'Haiku', color: 'var(--model-haiku, var(--done))' },
  { key: 'codex', name: 'Codex', color: 'var(--model-codex, var(--waiting))' },
];
const modelOf = (id: string) => MODELS.find((m) => id.toLowerCase().includes(m.key));

/** One slim stacked bar by model with a legend under it; only models with tokens appear. */
export function TokenBar({ byModel }: { byModel: Record<string, number> }) {
  const sums = MODELS.map((m) => ({
    ...m,
    n: Object.entries(byModel).filter(([id]) => modelOf(id) === m).reduce((a, [, v]) => a + v, 0),
  })).filter((s) => s.n > 0);
  const total = sums.reduce((a, s) => a + s.n, 0);
  return (
    <div aria-hidden>
      <div className="hm-tokenbar">
        {total === 0
          ? <div style={{ flex: 1, background: 'var(--border)' }} />
          : sums.map((s) => <div key={s.key} style={{ flex: s.n, background: s.color }} />)}
      </div>
      {sums.length > 0 && (
        <p className="hm-legend" style={{ marginTop: 6 }}>
          {sums.map((s) => <span key={s.key}><i className="hm-dot" style={{ background: s.color }} />{s.name} {Math.round((s.n / total) * 100)}%</span>)}
        </p>
      )}
    </div>
  );
}

const STATUS_COLOR: Record<SessionStatus, string> = {
  working: 'var(--working)', waiting: 'var(--waiting)', idle: 'var(--idle)', ended: 'var(--ended)', stale: 'var(--stale)',
};

export interface RecentChat { key: string; title: string; host: string; project: string; status: SessionStatus; last: number }

export function RecentChats({ chats, now, onOpen }: { chats: RecentChat[]; now: number; onOpen: (key: string) => void }) {
  if (chats.length === 0) return <p className="hm-empty">No chats yet</p>;
  return (
    <ul className="hm-list">
      {chats.map((c) => (
        <li key={c.key}>
          <button type="button" className="hm-row" onClick={() => onOpen(c.key)} aria-label={`${c.title}, ${c.status}, ${c.host}`}>
            <i className="hm-dot" style={{ background: STATUS_COLOR[c.status] ?? 'var(--idle)' }} aria-hidden />
            <span className="hm-row-main">
              <span className="hm-row-title">{c.title}</span>
              <span className="hm-row-sub">{c.host} · {c.project}</span>
            </span>
            <span className="hm-row-r">{ago(c.last, now)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const pullText = (p: Pull) =>
  p.isDraft ? 'draft' : p.state === 'merged' ? 'merged' : p.reviewRequested ? 'review requested' : p.state;

/** What changed today plus open pull requests, one list, small type icons. */
export function TodayList({ changes, pulls }: { changes: { text: string; value?: number }[]; pulls: Pull[] }) {
  if (changes.length === 0 && pulls.length === 0) return <p className="hm-empty">Nothing new yet</p>;
  return (
    <ul className="hm-list">
      {pulls.slice(0, 4).map((p) => (
        <li key={`${p.repo}#${p.number}`}>
          <a className="hm-row" href={p.url} target="_blank" rel="noopener noreferrer">
            <span className="hm-row-icon"><GitPullRequest size={13} aria-hidden /></span>
            <span className="hm-row-main">
              <span className="hm-row-title">{p.title}</span>
              <span className="hm-row-sub">{p.repo.split('/').pop()} #{p.number}{p.checks.total > 0 ? ` · checks ${p.checks.passed} of ${p.checks.total}` : ''}</span>
            </span>
            <span className="hm-row-r">{pullText(p)}</span>
          </a>
        </li>
      ))}
      {changes.slice(0, 6).map((c, i) => (
        <li key={i}>
          <div className="hm-row hm-row-static">
            <span className="hm-row-icon"><Activity size={13} aria-hidden /></span>
            <span className="hm-row-main"><span className="hm-row-title">{c.text}</span></span>
            <span />
          </div>
        </li>
      ))}
    </ul>
  );
}
