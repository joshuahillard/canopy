// One list of models and permission modes for every picker and the Settings screen.
// Server copy of the ids: server/claudeAdapter.mjs MODELS.
import type { PermissionMode } from './api';

export interface ModelInfo { id: string; label: string; family: 'fable' | 'opus' | 'sonnet' | 'haiku'; blurb: string }

export const MODELS: ModelInfo[] = [
  { id: 'claude-opus-5-5', label: 'Opus 5.5', family: 'opus', blurb: 'Plans, routes and handles hard builds' },
  { id: 'claude-fable-5-1', label: 'Fable 5.1', family: 'fable', blurb: 'Most capable; long, careful work' },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5', family: 'sonnet', blurb: 'Fast everyday coding and edits' },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5', family: 'haiku', blurb: 'Quick lookups and small checks' },
];

export interface ModeInfo { id: PermissionMode; label: string; blurb: string }

export const PERMISSION_MODES: ModeInfo[] = [
  { id: 'bypassPermissions', label: 'Full access', blurb: 'Runs tools without asking' },
  { id: 'acceptEdits', label: 'Accept edits', blurb: 'Edits files freely, asks before commands' },
  { id: 'default', label: 'Ask me', blurb: 'Asks before each tool' },
  { id: 'plan', label: 'Plan', blurb: 'Reads and plans, changes nothing' },
];

export const modelInfo = (id: string | null | undefined): ModelInfo | undefined =>
  MODELS.find((m) => id && id.replace(/\[.*\]$/, '') === m.id);
