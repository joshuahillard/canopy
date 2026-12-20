import type { LucideIcon } from 'lucide-react';
import {
  Activity, Calendar, CalendarDays, ChartColumn, ChartPie, CircleCheck, Cpu, Database, DollarSign, Folder, GitCommit, Grid3x3,
  Hash, Hourglass, ListChecks, MessageSquare, Radio, Star, Sun, Timer, TrendingUp, Wrench,
} from 'lucide-react';
import { Button } from '../ui/buttons';
import type { DashboardItem } from './types';
import { WIDGET_LABELS } from './types';

// Keyed by string so this compiles while 'tools' and 'cache' land in types.ts. Every widget id belongs to one group.
export const GROUPS: { title: string; ids: string[] }[] = [
  { title: 'Time', ids: ['productivity', 'timeByProject'] },
  { title: 'Live', ids: ['agentsWorking', 'waitingOnYou', 'liveStrip', 'activity', 'recent', 'today', 'stats'] },
  { title: 'Usage and cost', ids: ['costToday', 'tokensToday', 'usageGraph', 'costByDay', 'costByProject', 'models', 'month', 'cache'] },
  { title: 'Agents', ids: ['agentOutcomes', 'cloudAgents', 'agentTime', 'hours', 'topChats', 'tools', 'folders'] },
  { title: 'Code', ids: ['repoGraphs'] },
];

const DESCRIPTIONS: Record<string, string> = {
  productivity: 'Chats finished and time spent working with agents',
  timeByProject: 'Chat time split by project and topic',
  agentsWorking: 'How many agents are running right now',
  waitingOnYou: 'Chats stopped on a question or permission prompt',
  liveStrip: 'Activity pulse for the past few minutes',
  activity: 'Timeline of agent runs over the last two hours',
  recent: 'The chats you touched most recently',
  today: 'Cost, tokens and chats so far today',
  stats: 'Chats finished and how fast the first reply came',
  costToday: 'Estimated spend for the chosen range',
  tokensToday: 'Tokens used for the chosen range',
  usageGraph: 'One square per day for the past year, shaded by tokens or cost',
  costByDay: 'Bars for cost and tokens, one per day',
  costByProject: 'Estimated spend split by the project the work was on',
  models: 'Spend and tokens split by model',
  month: 'Month to date with a projection to month end',
  cache: 'Dollars saved by prompt caching and how much was read from cache',
  agentOutcomes: 'Dispatches that returned or failed, per agent type',
  cloudAgents: 'Local and cloud agent runs, by source',
  agentTime: 'Hours agents spent working for you',
  hours: 'Heatmap of weekday and hour when agents are busiest',
  topChats: 'The chats that cost the most',
  tools: 'Which tools agents call most and how often they fail',
  folders: 'Folders with the most agent activity',
  repoGraphs: 'Commits per day for each repo',
};

const ICONS: Record<string, LucideIcon> = {
  productivity: TrendingUp,
  timeByProject: ChartPie,
  agentsWorking: Activity,
  waitingOnYou: Hourglass,
  liveStrip: Radio,
  activity: ChartColumn,
  recent: MessageSquare,
  today: Sun,
  stats: ListChecks,
  costToday: DollarSign,
  tokensToday: Hash,
  usageGraph: CalendarDays,
  costByDay: TrendingUp,
  costByProject: DollarSign,
  models: Cpu,
  month: Calendar,
  cache: Database,
  agentOutcomes: CircleCheck,
  agentTime: Timer,
  hours: Grid3x3,
  topChats: Star,
  tools: Wrench,
  folders: Folder,
  repoGraphs: GitCommit,
};

const labels = WIDGET_LABELS as Record<string, string>;

export function AddWidgetTray({ hidden, onAdd, onClose, labelOf }: { hidden: DashboardItem[]; onAdd: (id: DashboardItem['id']) => void; onClose: () => void; labelOf?: (id: DashboardItem['id']) => string }) {
  const byId = new Map(hidden.map((i) => [i.id as string, i]));
  const charts = hidden.filter((i) => i.id.startsWith('chart:'));
  const groups = [...GROUPS, { title: 'Your charts', ids: charts.map((i) => i.id) }]
    .map((g) => ({ title: g.title, items: g.ids.map((id) => byId.get(id)).filter((i): i is DashboardItem => !!i) }))
    .filter((g) => g.items.length > 0);
  return (
    <section className="hm-dash-tray" aria-labelledby="hm-dash-tray-title">
      <div className="hm-dash-tray-head">
        <h2 id="hm-dash-tray-title" className="hm-dash-tray-title">Add widget</h2>
        <Button variant="primary" className="hm-dash-tray-done" onClick={onClose}>Done</Button>
      </div>
      {groups.length === 0
        ? <p className="dt-gallery-empty">Every widget is already on the dashboard.</p>
        : (
          <div className="dt-gallery">
            {groups.map((g) => (
              <div key={g.title} role="group" aria-label={g.title}>
                <h3 className="dt-group-title">{g.title}</h3>
                <div className="dt-cards">
                  {g.items.map((i) => {
                    const label = labels[i.id] ?? labelOf?.(i.id) ?? 'Chart';
                    const Icon = ICONS[i.id] ?? Activity;
                    return (
                      <div key={i.id} className="dt-card">
                        <Icon className="dt-card-icon" size={16} strokeWidth={1.75} aria-hidden />
                        <div className="dt-card-text">
                          <div className="dt-card-name" title={label}>{label}</div>
                          <div className="dt-card-desc" id={`dt-desc-${i.id}`}>{DESCRIPTIONS[i.id] ?? ''}</div>
                        </div>
                        <Button className="dt-card-add" aria-label={`Add ${label}`} aria-describedby={`dt-desc-${i.id}`}
                          onClick={(e) => {
                            // The card disappears once added; keep focus in the gallery, or on Done when it empties.
                            const all = Array.from(document.querySelectorAll<HTMLElement>('.dt-card-add'));
                            const at = all.indexOf(e.currentTarget);
                            const next = all[at + 1] ?? all[at - 1];
                            onAdd(i.id);
                            requestAnimationFrame(() => (next?.isConnected ? next : document.querySelector<HTMLElement>('.hm-dash-tray-done'))?.focus());
                          }}>Add</Button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
    </section>
  );
}
