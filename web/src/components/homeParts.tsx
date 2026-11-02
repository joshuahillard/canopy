import { memo, useSyncExternalStore } from 'react';
import { Activity, GitPullRequest } from 'lucide-react';
import type { SessionStatus, Tokens } from '../../../shared/types';
import { sharedPollStore } from '../api';
import { modelShares } from '../numbers';
import { modelInfo } from '../models';
import { isPriced } from '../prices';

export interface Metrics {
  agentsWorking: number; waitingOnYou: number;
  tokensToday: { byModel: Record<string, number>; total: number; tokensByModel: Record<string, Tokens>; excludesCacheReads: boolean };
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
  const store = sharedPollStore<T>(url, everyMs);
  const data = useSyncExternalStore(store.subscribe, store.getSnapshot);
  return data && typeof data === 'object' && (!expect || expect.every(key => key in data)) ? data : null;
}

export function useMetrics(): Metrics | null {
  return usePoll<Metrics>('api/metrics', 10_000);
}

export const fmtTokens = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K` : String(Math.round(n));
export const fmtCost = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** A model's cost cell: unpriced models (GPT, Grok) read 'No price' instead of $0.00. */
export const fmtModelCost = (model: string, n: number) => (n === 0 && !isPriced(model) ? 'No price' : fmtCost(n));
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
  { key: 'fable', name: 'Fable', color: 'var(--model-fable, var(--main))' },
  { key: 'codex', name: 'Codex', color: 'var(--model-codex, var(--waiting))' },
];
const modelOf = (id: string) => MODELS.find((m) => id.toLowerCase().includes(m.key));

/** Every model uses the full token total as its denominator. */
export const TokenBar = memo(function TokenBar({ byModel }: { byModel: Record<string, number> }) {
  const shares = modelShares(byModel).filter(s => s.tokens > 0).sort((a, b) => b.tokens - a.tokens);
  return (
    <div>
      <div className="hm-tokenbar">
        {shares.every(s => s.tokens === 0)
          ? <div style={{ flex: 1, background: 'var(--border)' }} />
          : shares.filter(s => s.tokens > 0).map(s => <div key={s.model} style={{ flex: s.tokens, background: modelOf(s.model)?.color ?? 'var(--text-3)' }} />)}
      </div>
      {shares.length > 0 && (
        <p className="hm-legend" style={{ marginTop: 6 }}>
          {shares.slice(0, 3).map(s => <span key={s.model} title={s.model}><i className="hm-dot" aria-hidden style={{ background: modelOf(s.model)?.color ?? 'var(--text-3)' }} />{modelInfo(s.model)?.label ?? s.model} {Math.round(s.percent)}%</span>)}
          {shares.length > 3 && (() => {
            const rest = shares.slice(3).map(s => `${modelInfo(s.model)?.label ?? s.model} ${Math.round(s.percent)}%`).join(', ');
            return <span title={rest}>+{shares.length - 3} more<span className="sr-only">: {rest}</span></span>;
          })()}
        </p>
      )}
    </div>
  );
}, (prev, next) => Object.keys(prev.byModel).length === Object.keys(next.byModel).length
  && Object.entries(prev.byModel).every(([model, tokens]) => next.byModel[model] === tokens));

const STATUS_COLOR: Record<SessionStatus, string> = {
  working: 'var(--working)', waiting: 'var(--waiting)', idle: 'var(--idle)', ended: 'var(--ended)', stale: 'var(--stale)',
};

export interface RecentChat { key: string; title: string; host: string; project: string; status: SessionStatus; last: number }

export function RecentChats({ chats, now, onOpen, showHost = false }: { chats: RecentChat[]; now: number; onOpen: (key: string) => void; showHost?: boolean }) {
  if (chats.length === 0) return <p className="hm-empty">No chats yet</p>;
  return (
    <ul className="hm-list">
      {chats.map((c) => (
        <li key={c.key}>
          <button type="button" className="hm-row" onClick={() => onOpen(c.key)}>
            <i className="hm-dot" style={{ background: STATUS_COLOR[c.status] ?? 'var(--idle)' }} aria-hidden />
            <span className="hm-row-main">
              <span className="hm-row-title">{c.title}</span>
              <span className="hm-row-sub">{c.status === 'waiting' ? 'Waiting on you' : c.status === 'stale' ? 'Stale' : c.project || c.status}</span>
            </span>
            <span className="hm-row-r">{showHost && c.host ? `${c.host} ` : ''}{ago(c.last, now)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const pullText = (p: Pull) =>
  p.isDraft ? 'draft' : p.state === 'merged' ? 'merged' : p.reviewRequested ? 'review requested' : p.state;

/** What changed today plus open pull requests, one list, small type icons. */
export function TodayList({ changes: all, pulls }: { changes: { text: string; value?: number | null }[]; pulls: Pull[] }) {
  // Counts of zero ("0 rules added", "No failed runs") are left out; a 0% comparison still says something.
  const changes = all.filter((c) => c.value !== null && (c.value !== 0 || c.text.includes('%')));
  if (changes.length === 0 && pulls.length === 0) return <p className="hm-empty">Nothing new today</p>;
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
