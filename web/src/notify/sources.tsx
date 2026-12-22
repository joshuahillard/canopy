import { Bell, CalendarDays, Cloud, ListChecks, Mail, MessageSquare, Network, Server, Sprout, Terminal } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ConnectorIcon } from '../connectors/ConnectorIcon';

const NAMES: Record<string, string> = {
  github: 'GitHub', linear: 'Linear', gmail: 'Gmail', calendar: 'Calendar', slack: 'Slack', clickup: 'ClickUp',
  systems: 'Systems', cloud: 'Cloud agents', canopy: 'Canopy', script: 'Script', workgraph: 'Work graph',
};
const ICONS: Record<string, LucideIcon> = {
  gmail: Mail, calendar: CalendarDays, slack: MessageSquare, clickup: ListChecks,
  systems: Server, cloud: Cloud, canopy: Sprout, script: Terminal, workgraph: Network,
};
export const sourceName = (id: string) => NAMES[id] ?? id;

export function SourceMark({ source, size = 16 }: { source: string; size?: number }) {
  if (source === 'github' || source === 'linear') return <ConnectorIcon id={source} icon="" size={size} />;
  const Icon = ICONS[source] ?? Bell;
  return <Icon size={size} aria-hidden />;
}

const at9 = (days: number) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(9, 0, 0, 0); return d.toISOString(); };
const hours = (n: number) => new Date(Date.now() + n * 3_600_000).toISOString();
const SNOOZE: { value: string; label: string; until: () => string }[] = [
  { value: '1h', label: '1 hour', until: () => hours(1) },
  { value: '3h', label: '3 hours', until: () => hours(3) },
  { value: 'tomorrow', label: 'Tomorrow 9:00', until: () => at9(1) },
  { value: 'week', label: 'Next week', until: () => at9(7) },
];
export const SNOOZE_ENTRIES = SNOOZE.map(({ value, label }) => ({ value, label }));
/** ISO time a snooze choice ends, or undefined for an unknown choice. */
export const snoozeUntil = (value: string) => SNOOZE.find((s) => s.value === value)?.until();
