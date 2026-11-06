// The agent CLIs Settings > Providers lists, installed or not, and the per-scope picker preferences.
import type { LogoKind } from '../../logos';
import type { AppSettings } from '../../Settings';

export interface CliModel { id: string; name: string }
export interface CliInfo {
  id: string;
  name: string;
  logo?: LogoKind;
  /** What the row offers when Canopy has no live catalog for it (not installed, or a harness Canopy cannot list). */
  models: CliModel[];
  /** The command that installs it, when there is one line for it. */
  install?: string;
}

const win = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);
/** A curl | sh installer does not run in PowerShell, so Windows gets no command rather than a broken one. */
const unix = (cmd: string) => (win ? undefined : cmd);

export const CLIS: CliInfo[] = [
  { id: 'claude', name: 'Claude Code', logo: 'claude', models: [{ id: 'claude-opus-5-5', name: 'Opus 5.5' }] },
  { id: 'codex', name: 'Codex', logo: 'codex', models: [{ id: 'gpt-6.1-sol', name: 'GPT-6.1 Sol' }] },
  { id: 'cursor', name: 'Cursor', logo: 'cursor', models: [{ id: 'composer-2.5', name: 'Composer 2.5' }] },
  { id: 'grok', name: 'Grok Build', logo: 'grok', install: unix('curl -fsSL https://x.ai/cli/install.sh | bash'), models: [{ id: 'grok-4.6', name: 'Grok 4.6' }] },
  {
    id: 'opencode', name: 'OpenCode',
    models: [
      { id: 'glm-5', name: 'GLM 5' }, { id: 'gpt-5.4', name: 'GPT-5.4' }, { id: 'grok-4.5', name: 'Grok 4.5' },
      { id: 'kimi-k2.5', name: 'Kimi K2.5' }, { id: 'minimax-m2.5', name: 'MiniMax M2.5' }, { id: 'qwen-3.5', name: 'Qwen 3.5' },
    ],
  },
  { id: 'pi', name: 'Pi', install: 'npm i -g @earendil-works/pi-coding-agent', models: [{ id: 'default', name: 'Default' }] },
  { id: 'omp', name: 'omp', install: unix('curl -fsSL https://omp.sh/install | sh'), models: [{ id: 'default', name: 'Default' }] },
  { id: 'fx', name: 'fx', install: unix('curl -fsSL https://fx.sh/setup.sh | bash'), models: [{ id: 'zai/glm-5.2-fast', name: 'GLM 5.2 Fast' }] },
  { id: 'hermes', name: 'Hermes Agent', install: 'Install from hermes-agent.nousresearch.com, then run hermes model', models: [{ id: 'default', name: 'Configured model' }] },
  { id: 'antigravity', name: 'Antigravity', models: [{ id: 'gemini-3.8-flash-high', name: 'Gemini 3.8 Flash (High)' }] },
  {
    id: 'devin', name: 'Devin', models: [{ id: 'adaptive', name: 'Adaptive' }],
    install: win ? 'irm https://static.devin.ai/cli/setup.ps1 | iex' : 'curl -fsSL https://cli.devin.ai/install.sh | bash',
  },
];

/** The line under a CLI row when Canopy cannot find its binary. It never blames a login. */
export const unavailableHint = (c: CliInfo) =>
  `${c.name} CLI not found${c.install ? ` (\`${c.install}\`)` : ''}. Install it, or restart Canopy if it is already installed.`;

export type Providers = NonNullable<AppSettings['providers']>;
export type ScopePrefs = { hidden?: string[]; model?: Record<string, string> };

/** The picker preferences for one scope: a project folder, or Global when folder is null. */
export const scopePrefs = (p: Providers | undefined, folder: string | null): ScopePrefs =>
  (folder ? p?.projects?.[folder] : p) ?? {};

/** providers with a patch applied to one scope. Global edits hidden and model; a project edits projects[folder]. */
export function withScopePrefs(p: Providers | undefined, folder: string | null, patch: ScopePrefs): Providers {
  if (!folder) return { ...p, ...patch };
  return { ...p, projects: { ...p?.projects, [folder]: { ...p?.projects?.[folder], ...patch } } };
}

/** Whether a provider is in the new-chat picker for a folder. Hidden globally, or in that project, keeps it out. */
export const inPicker = (p: Providers | undefined, folder: string | null, id: string) =>
  !(p?.hidden ?? []).includes(id) && !(folder && (p?.projects?.[folder]?.hidden ?? []).includes(id));
