import type { Branch, CanopyTree } from './treeModel.ts';
import { clampWords, shortAge, tokensLabel } from './live.ts';

/** A lane that needs attention, with the word shown beside its colour. */
export type Problem = 'failed' | 'quiet' | 'waiting';
export const PROBLEM_WORD: Record<Problem, string> = { failed: 'Failed', quiet: 'Quiet', waiting: 'Waiting on you' };

/** One phrasing wherever a worker's usage is missing, with the reason for a tooltip. */
export const USAGE_MISSING = 'Usage not reported';
export const USAGE_MISSING_WHY = "The engine's hooks did not send a model or token count.";

export interface Lane {
  branch: Branch;
  /** Indent steps under the section's top level: 0 for the chat and for workers it dispatched. */
  indent: number;
  problem: Problem | null;
}

export interface LaneSections {
  main: Lane;
  /** Running or waiting on you: pinned under the chat lane, indented under any pinned dispatcher. */
  now: Lane[];
  /** Everything else, in dispatch order, children under the agent that sent them. */
  rest: Lane[];
}

export interface ProblemCounts { failed: number; quiet: number; waiting: number }

/** Pinned as running now. A quiet worker is a problem, not running, so it stays in place with its mark. */
const pinned = (b: Branch) => b.status === 'running' || b.status === 'waiting';

export function problemOf(b: Branch): Problem | null {
  return b.status === 'failed' || b.status === 'quiet' || b.status === 'waiting' ? b.status : null;
}

/** Depth-first in start order, so a dispatched agent sits right under the agent that sent it. */
function walk(tree: CanopyTree, id: string, out: Branch[]) {
  const children = tree.byId.get(id)!.children.map(c => tree.byId.get(c)!).sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
  for (const child of children) { out.push(child); walk(tree, child.id, out); }
}

function pinnedAncestors(tree: CanopyTree, b: Branch): number {
  let n = 0;
  for (let p = b.parentId && tree.byId.get(b.parentId); p && p.parentId; p = p.parentId ? tree.byId.get(p.parentId) : undefined) if (pinned(p)) n++;
  return n;
}

export function laneSections(tree: CanopyTree): LaneSections {
  const ordered: Branch[] = [];
  walk(tree, tree.trunk.id, ordered);
  const lane = (b: Branch): Lane => ({ branch: b, indent: Math.max(0, b.depth - 1), problem: problemOf(b) });
  return {
    main: { branch: tree.trunk, indent: 0, problem: problemOf(tree.trunk) },
    now: ordered.filter(pinned).map(b => ({ ...lane(b), indent: pinnedAncestors(tree, b) })),
    rest: ordered.filter(b => !pinned(b)).map(lane),
  };
}

export function problemCounts(tree: CanopyTree): ProblemCounts {
  const counts: ProblemCounts = { failed: 0, quiet: 0, waiting: 0 };
  for (const b of [tree.trunk, ...tree.branches]) { const p = problemOf(b); if (p) counts[p]++; }
  return counts;
}

/** "2 failed · 1 quiet · 1 waiting on you", or null when nothing needs attention. */
export function problemSummary(c: ProblemCounts): string | null {
  const parts = [c.failed && `${c.failed} failed`, c.quiet && `${c.quiet} quiet`, c.waiting && `${c.waiting} waiting on you`].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

/** Colour of a lane's bar: the model family, so Opus, Fable, Haiku, Codex, Grok and Composer read apart at a glance. */
export function laneColor(b: Branch): string {
  if (b.modelLabel === 'Model unknown') return 'var(--idle)';
  const id = (b.modelId ?? '').toLowerCase();
  if (/grok/.test(id) || b.engine === 'grok') return 'var(--model-grok)';
  if (b.engine === 'codex' || /^gpt|codex/.test(id)) return 'var(--model-codex)';
  if (b.engine === 'cursor') return 'color-mix(in srgb, var(--text) 70%, var(--text-2))';
  for (const family of ['fable', 'haiku', 'sonnet', 'opus'] as const) if (id.includes(family)) return `var(--model-${family})`;
  return 'var(--model-opus)';
}

/** First sentence of a result without markdown marks, cut at a word. */
export function shortResult(text: string | null, max = 90): string | null {
  const first = (text ?? '').replace(/\*\*|__|`/g, '').replace(/^[#>\s]+/, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s/)[0]?.replace(/[.\s]+$/, '');
  return first ? clampWords(first, max) : null;
}

/** The lane's one line: what it is doing now, why it needs you, or what it returned. */
export function laneLine(b: Branch, now: number): string {
  switch (b.status) {
    case 'running': return b.step ? b.step[0].toUpperCase() + b.step.slice(1) : 'Working';
    case 'waiting': return 'Waiting for your answer';
    case 'quiet': return `No update for ${shortAge(Math.max(0, now - (b.end ?? b.start)))}`;
    case 'failed': return shortResult(b.result) ?? 'Returned an error';
    case 'done': return shortResult(b.result) ?? (b.parentId ? 'Returned' : 'Idle');
  }
}

/** Model and tokens: "Opus 5.5 · 12.4k tokens". */
export function laneMeta(b: Branch): string {
  const model = b.modelLabel === 'Model unknown' ? null : b.modelLabel;
  return [model, b.tokens > 0 ? tokensLabel(b.tokens) : USAGE_MISSING].filter(Boolean).join(' · ');
}

/** Where a lane's bar starts: the chat lane starts with the run, even when its own start was recorded late. */
export const barStart = (b: Branch, tree: CanopyTree) => (b.parentId ? b.start : runOrigin(tree));

/** Where a lane's bar ends: its return, or the cutoff while it still runs. */
export const barEnd = (b: Branch, at: number) => Math.max(b.start, b.end ?? at);

export interface Window { t0: number; t1: number }

/** The whole run with a small margin after the newest moment, so a running bar and the now line never sit on the edge. */
/** The run's first moment. Hook history can record a chat's start after workers it had already sent, so the earliest bar wins. */
export const runOrigin = (tree: CanopyTree) => Math.min(tree.start, ...tree.branches.map(b => b.start));

export function fitWindow(tree: CanopyTree, at: number): Window {
  const t0 = runOrigin(tree);
  const last = Math.max(tree.end, ...[tree.trunk, ...tree.branches].map(b => barEnd(b, at)));
  const span = Math.max(60_000, last - t0);
  return { t0, t1: t0 + span * 1.03 };
}

const MIN_SPAN = 5_000;

/** Zoom by `factor` (above 1 zooms in) around a point `anchor` (0 to 1 across the track), kept inside the fitted window. */
export function zoomWindow(w: Window, factor: number, anchor: number, fit: Window): Window {
  const span = w.t1 - w.t0;
  const fitSpan = fit.t1 - fit.t0;
  const next = Math.min(fitSpan, Math.max(Math.min(MIN_SPAN, fitSpan), span / factor));
  const at = w.t0 + span * Math.min(1, Math.max(0, anchor));
  return clampWindow({ t0: at - next * anchor, t1: at - next * anchor + next }, fit);
}

/** Pan by a fraction of the visible span, kept inside the fitted window. */
export const panWindow = (w: Window, fraction: number, fit: Window): Window =>
  clampWindow({ t0: w.t0 + (w.t1 - w.t0) * fraction, t1: w.t1 + (w.t1 - w.t0) * fraction }, fit);

function clampWindow(w: Window, fit: Window): Window {
  const span = Math.min(w.t1 - w.t0, fit.t1 - fit.t0);
  const t0 = Math.min(Math.max(w.t0, fit.t0), fit.t1 - span);
  return { t0, t1: t0 + span };
}

const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600].map(s => s * 1000);

/** Elapsed-time gridlines from the chat's start: "0", "30s", "5m", "1h 10m". At most `max` inside the window. */
export function axisTicks(w: Window, start: number, max: number): { t: number; label: string }[] {
  const span = w.t1 - w.t0;
  const step = STEPS.find(s => span / s <= max) ?? STEPS.at(-1)!;
  const ticks: { t: number; label: string }[] = [];
  for (let e = Math.ceil((w.t0 - start) / step) * step; start + e <= w.t1; e += step) {
    ticks.push({ t: start + e, label: e === 0 ? '0' : shortAge(e).replace(/ 0m$/, '') });
  }
  return ticks;
}
