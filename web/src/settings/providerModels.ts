import type { AppSettings } from '../Settings';
import type { LogoKind } from '../logos';

export interface CliModel { id: string; name: string }
export interface CliInfo { id: string; name: string; logo?: LogoKind; models: CliModel[]; install?: string }

const WINDOWS = typeof navigator !== 'undefined' && /Windows/.test(navigator.userAgent);
const unixOnly = (cmd: string) => (WINDOWS ? undefined : cmd);
const one = (id: string, name: string): CliModel[] => [{ id, name }];

export const CLIS: CliInfo[] = [
  { id: 'claude', name: 'Claude Code', logo: 'claude', models: one('claude-opus-5-5', 'Opus 5.5') },
  { id: 'codex', name: 'Codex', logo: 'codex', models: one('gpt-6.1-sol', 'GPT-6.1 Sol') },
  { id: 'cursor', name: 'Cursor', logo: 'cursor', models: one('composer-2.5', 'Composer 2.5') },
  { id: 'grok', name: 'Grok Build', logo: 'grok', models: one('grok-4.6', 'Grok 4.6'), install: unixOnly('curl -fsSL https://x.ai/cli/install.sh | bash') },
  {
    id: 'opencode', name: 'OpenCode',
    models: [
      { id: 'glm-5', name: 'GLM 5' }, { id: 'gpt-5.4', name: 'GPT-5.4' }, { id: 'grok-4.5', name: 'Grok 4.5' },
      { id: 'kimi-k2.5', name: 'Kimi K2.5' }, { id: 'minimax-m2.5', name: 'MiniMax M2.5' }, { id: 'qwen-3.5', name: 'Qwen 3.5' },
    ],
  },
  { id: 'pi', name: 'Pi', models: one('default', 'Default'), install: 'npm i -g @earendil-works/pi-coding-agent' },
  { id: 'omp', name: 'omp', models: one('default', 'Default'), install: unixOnly('curl -fsSL https://omp.sh/install | sh') },
  { id: 'fx', name: 'fx', models: one('zai/glm-5.2-fast', 'GLM 5.2 Fast'), install: unixOnly('curl -fsSL https://fx.sh/setup.sh | bash') },
  { id: 'hermes', name: 'Hermes Agent', models: one('default', 'Your configured model'), install: 'Install it from hermes-agent.nousresearch.com, then run hermes model.' },
  { id: 'antigravity', name: 'Antigravity', models: one('gemini-3.8-flash-high', 'Gemini 3.8 Flash (High)') },
  {
    id: 'devin', name: 'Devin', models: one('adaptive', 'Adaptive'),
    install: WINDOWS ? 'irm https://static.devin.ai/cli/setup.ps1 | iex' : 'curl -fsSL https://cli.devin.ai/install.sh | bash',
  },
];

export const unavailableHint = (cli: CliInfo) =>
  `${cli.name} CLI not found${cli.install ? ` (\`${cli.install}\`)` : ''}. Install it, or restart Canopy if it is already installed.`;

export type Providers = NonNullable<AppSettings['providers']>;
export type ScopePrefs = { hidden?: string[]; model?: Record<string, string> };

export const scopePrefs = (p: AppSettings['providers'], folder: string | null): ScopePrefs =>
  folder ? p?.projects?.[folder] ?? {} : p ?? {};

export const withScopePrefs = (p: AppSettings['providers'], folder: string | null, patch: ScopePrefs): Providers =>
  folder
    ? { ...p, projects: { ...p?.projects, [folder]: { ...p?.projects?.[folder], ...patch } } }
    : { ...p, ...patch };

export const inPicker = (p: AppSettings['providers'], folder: string | null, id: string) =>
  !p?.hidden?.includes(id) && !(folder && p?.projects?.[folder]?.hidden?.includes(id));
