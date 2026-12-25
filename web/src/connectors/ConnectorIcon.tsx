import { Plug, Terminal, type LucideIcon } from 'lucide-react';
import { BrandLogo, type LogoKind } from '../logos';

const BRANDS: Record<string, LogoKind> = { claude: 'claude', codex: 'codex', cursor: 'cursor', antigravity: 'antigravity', grok: 'grok', linear: 'linear', github: 'github', google: 'google', zendesk: 'zendesk', granola: 'granola' };
const ICONS: Record<string, LucideIcon> = { terminal: Terminal };

/** Brand logo when the connector has one, else the lucide icon named by the server, else a plug. */
export function ConnectorIcon({ id, icon, size = 15 }: { id: string; icon: string; size?: number }) {
  const brand = BRANDS[id];
  if (brand) return <BrandLogo kind={brand} size={size} />;
  const Icon = ICONS[icon.toLowerCase()] ?? Plug;
  return <Icon size={size} aria-hidden />;
}

export const INSTALL_URL: Record<string, string> = {
  claude: 'https://docs.anthropic.com/en/docs/claude-code',
  codex: 'https://github.com/openai/codex',
  cursor: 'https://cursor.com/cli',
  grok: 'https://x.ai',
};
