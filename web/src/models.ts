// One list of models and permission modes for every picker and the Settings screen.
// Server copy of the ids: server/claudeAdapter.mjs MODELS.
import type { Effort, PermissionMode } from './api';

export type Engine = 'claude' | 'codex' | 'cursor' | 'antigravity';

export const ENGINES: { id: Engine; label: string; color: string }[] = [
  { id: 'claude', label: 'Claude', color: '#d97757' },
  { id: 'codex', label: 'Codex', color: '#10a37f' },
  { id: 'cursor', label: 'Cursor', color: '#c8c8d0' },
  { id: 'antigravity', label: 'Antigravity', color: 'var(--model-antigravity, #5a9bff)' },
];

export interface ModelInfo { id: string; label: string; engine: Engine; family: string; blurb: string }

export const MODELS: ModelInfo[] = [
  // Family aliases: the CLI runs that family's newest model, so the list never goes stale.
  { id: 'opus', label: 'Opus', engine: 'claude', family: 'opus', blurb: 'Plans, routes and handles hard builds' },
  { id: 'fable', label: 'Fable', engine: 'claude', family: 'fable', blurb: 'Most capable; long, careful work' },
  { id: 'sonnet', label: 'Sonnet', engine: 'claude', family: 'sonnet', blurb: 'Fast everyday coding and edits' },
  { id: 'haiku', label: 'Haiku', engine: 'claude', family: 'haiku', blurb: 'Quick lookups and small checks' },
  { id: 'gpt-6.1-sol', label: 'GPT-6.1 Sol', engine: 'codex', family: 'sol', blurb: 'First pick for writing and fixing code' },
  { id: 'gpt-6-astra', label: 'GPT-6 Astra', engine: 'codex', family: 'astra', blurb: 'Top tier for long, hard builds' },
  { id: 'gpt-6-luna', label: 'GPT-6 Luna', engine: 'codex', family: 'luna', blurb: 'Cheapest; lookups and small edits' },
  { id: 'composer-2.5', label: 'Composer 2.5', engine: 'cursor', family: 'composer', blurb: 'Fast multi-file edits' },
  { id: 'grok-4.7-high', label: 'Grok 4.7 High', engine: 'cursor', family: 'grok', blurb: 'Reviews, scorecards and long reads' },
  { id: 'grok-4.7-xhigh', label: 'Grok 4.7 Extra High', engine: 'cursor', family: 'grok', blurb: 'Hard reviews' },
  { id: 'gemini-4-neon-high', label: 'Gemini Neon (High)', engine: 'antigravity', family: 'neon', blurb: "Antigravity's default model" },
  { id: 'gemini-4-neon-low', label: 'Gemini Neon (Low)', engine: 'antigravity', family: 'neon', blurb: 'Neon at low effort' },
  { id: 'gemini-4-carbon-high', label: 'Gemini Carbon (High)', engine: 'antigravity', family: 'carbon', blurb: 'Carbon at high effort' },
];

export interface ModeInfo { id: PermissionMode; label: string; blurb: string }

export const PERMISSION_MODES: ModeInfo[] = [
  { id: 'bypassPermissions', label: 'Full access', blurb: 'Runs tools without asking' },
  { id: 'acceptEdits', label: 'Accept edits', blurb: 'Edits files freely, asks before commands' },
  { id: 'auto', label: 'Auto', blurb: 'Approves safe tools, asks about the rest' },
  { id: 'default', label: 'Ask me', blurb: 'Asks before each tool' },
  { id: 'plan', label: 'Plan', blurb: 'Reads and plans, changes nothing' },
];

const CLAUDE_ID = /^claude-(opus|fable|sonnet|haiku)-(\d+)(?:-(\d+))?/;
const versionOf = (id: string) => { const m = CLAUDE_ID.exec(id); return m ? +m[2] * 1000 + +(m[3] ?? 0) : -1; };
// Newest Claude id seen per family, so an alias shows the version it actually runs.
const newest: Record<string, string> = {};
export function noteModel(id: string | null | undefined) {
  const family = id ? CLAUDE_ID.exec(id)?.[1] : undefined;
  if (family && versionOf(id!) > versionOf(newest[family] ?? '')) newest[family] = id!.replace(/\[.*\]$/, '');
}

/** A Claude alias shows the newest version seen; a full Claude id is labeled from its own version. */
export const modelInfo = (id: string | null | undefined): ModelInfo | undefined => {
  if (!id) return undefined;
  const bare = id.replace(/\[.*\]$/, '');
  const known = MODELS.find((m) => m.id === bare);
  const full = known?.engine === 'claude' ? newest[known.family] : bare;
  const m = full ? CLAUDE_ID.exec(full) : null;
  if (!m) return known;
  const alias = MODELS.find((x) => x.id === m[1])!;
  return { ...alias, id: bare, label: `${alias.label} ${m[2]}${m[3] ? `.${m[3]}` : ''}` };
};

export const engineOf = (id: string | null | undefined): Engine =>
  modelInfo(id)?.engine ?? (/^(gpt|o\d|codex)/i.test(id ?? '') ? 'codex' : /^(composer|grok|cursor)/i.test(id ?? '') ? 'cursor' : /^gemini-/i.test(id ?? '') ? 'antigravity' : 'claude');

/** A model a chat can start on: a built-in one, or a Codex, Cursor or Antigravity model that only the live CLI list names. */
export const choosableModel = (id: unknown): id is string =>
  typeof id === 'string' && !!id && (MODELS.some((m) => m.id === id) || engineOf(id) !== 'claude');

export const engineColor =(engine: Engine) => ENGINES.find((e) => e.id === engine)!.color;

export const EFFORTS: { id: Effort; label: string }[] = [
  { id: 'low', label: 'Low' }, { id: 'medium', label: 'Medium' }, { id: 'high', label: 'High' }, { id: 'xhigh', label: 'Extra high' }, { id: 'max', label: 'Max' },
];

/** Context window when a result reports none: one million for a [1m] model id, Antigravity's 512K for Gemini (antigravity.google/docs/models), else 200k. */
export const contextWindowOf = (model: string | null | undefined) =>
  /\[1m\]/i.test(model ?? '') ? 1_000_000 : engineOf(model) === 'antigravity' ? 512_000 : 200_000;

export const contextPercent = (used: number, window: number) => window > 0 ? Math.min(100, Math.round((used / window) * 100)) : 0;
