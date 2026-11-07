// One list of models and permission modes for every picker and the Settings screen.
// Server copy of the ids: server/claudeAdapter.mjs MODELS.
import type { Effort, PermissionMode } from './api';

export type Engine = 'claude' | 'codex' | 'cursor';

export const ENGINES: { id: Engine; label: string; color: string }[] = [
  { id: 'claude', label: 'Claude', color: '#d97757' },
  { id: 'codex', label: 'Codex', color: '#10a37f' },
  { id: 'cursor', label: 'Cursor', color: '#c8c8d0' },
];

export interface ModelInfo { id: string; label: string; engine: Engine; family: string; blurb: string }

export const MODELS: ModelInfo[] = [
  { id: 'claude-opus-5-5', label: 'Opus 5.5', engine: 'claude', family: 'opus', blurb: 'Plans, routes and handles hard builds' },
  { id: 'claude-fable-5-1', label: 'Fable 5.1', engine: 'claude', family: 'fable', blurb: 'Most capable; long, careful work' },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5', engine: 'claude', family: 'sonnet', blurb: 'Fast everyday coding and edits' },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5', engine: 'claude', family: 'haiku', blurb: 'Quick lookups and small checks' },
  { id: 'gpt-6.1-sol', label: 'GPT-6.1 Sol', engine: 'codex', family: 'sol', blurb: 'First pick for writing and fixing code' },
  { id: 'gpt-6-astra', label: 'GPT-6 Astra', engine: 'codex', family: 'astra', blurb: 'Top tier for long, hard builds' },
  { id: 'gpt-6-luna', label: 'GPT-6 Luna', engine: 'codex', family: 'luna', blurb: 'Cheapest; lookups and small edits' },
  { id: 'composer-2.5', label: 'Composer 2.5', engine: 'cursor', family: 'composer', blurb: 'Fast multi-file edits' },
  { id: 'grok-4.7-high', label: 'Grok 4.7 High', engine: 'cursor', family: 'grok', blurb: 'Reviews, scorecards and long reads' },
  { id: 'grok-4.7-xhigh', label: 'Grok 4.7 Extra High', engine: 'cursor', family: 'grok', blurb: 'Hard reviews' },
];

export interface ModeInfo { id: PermissionMode; label: string; blurb: string }

export const PERMISSION_MODES: ModeInfo[] = [
  { id: 'bypassPermissions', label: 'Full access', blurb: 'Runs tools without asking' },
  { id: 'acceptEdits', label: 'Accept edits', blurb: 'Edits files freely, asks before commands' },
  { id: 'auto', label: 'Auto', blurb: 'Approves safe tools, asks about the rest' },
  { id: 'default', label: 'Ask me', blurb: 'Asks before each tool' },
  { id: 'plan', label: 'Plan', blurb: 'Reads and plans, changes nothing' },
];

export const modelInfo = (id: string | null | undefined): ModelInfo | undefined =>
  MODELS.find((m) => id && id.replace(/\[.*\]$/, '') === m.id);

export const engineOf = (id: string | null | undefined): Engine =>
  modelInfo(id)?.engine ?? (/^(gpt|o\d|codex)/i.test(id ?? '') ? 'codex' : /^(composer|grok|cursor)/i.test(id ?? '') ? 'cursor' : 'claude');

/** A model a chat can start on: a built-in one, or a Codex or Cursor model that only the live CLI list names. */
export const choosableModel = (id: unknown): id is string =>
  typeof id === 'string' && !!id && (MODELS.some((m) => m.id === id) || engineOf(id) !== 'claude');

export const engineColor =(engine: Engine) => ENGINES.find((e) => e.id === engine)!.color;


export const EFFORTS: { id: Effort; label: string }[] = [
  { id: 'low', label: 'Low' }, { id: 'medium', label: 'Medium' }, { id: 'high', label: 'High' }, { id: 'xhigh', label: 'Extra high' }, { id: 'max', label: 'Max' },
];

/** Context window by family, used when a result reports none; a [1m] model id has one million. */
export const contextWindowOf = (model: string | null | undefined) =>
  /\[1m\]/i.test(model ?? '') ? 1_000_000 : 200_000;

export const contextPercent = (used: number, window: number) => window > 0 ? Math.min(100, Math.round((used / window) * 100)) : 0;
