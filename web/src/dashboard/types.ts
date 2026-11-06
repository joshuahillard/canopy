import type { UsageRange } from './usageMath';

export const WIDGET_IDS = [
  'productivity',
  'timeByProject',
  'agentsWorking',
  'waitingOnYou',
  'costToday',
  'tokensToday',
  'liveStrip',
  'usageGraph',
  'costByDay',
  'costByProject',
  'models',
  'agentOutcomes',
  'folders',
  'agentTime',
  'month',
  'topChats',
  'hours',
  'tools',
  'cache',
  'repoGraphs',
  'stats',
  'activity',
  'recent',
  'today',
  'cloudAgents',
] as const;

export type WidgetId = (typeof WIDGET_IDS)[number];
/** A layout item is a built-in widget or a custom chart (`chart:<chart id>`). */
export type ItemId = WidgetId | `chart:${string}`;
export const isChartItem = (id: string): id is `chart:${string}` => id.startsWith('chart:');
/** 1 = quarter row, 2 = half row, 3 = full row. */
export type WidgetSize = 1 | 2 | 3;
export type TileTimeRange = UsageRange;

export type IndicatorTileId = Extract<WidgetId, 'agentsWorking' | 'waitingOnYou' | 'costToday' | 'tokensToday'>;

export type DashboardItem = {
  id: ItemId;
  size: WidgetSize;
  hidden: boolean;
  range?: TileTimeRange;
  /** List widgets show twice as many rows. */
  tall?: boolean;
  /** Id of the data set this widget reads instead of the dashboard range. */
  dataSet?: string;
  /** Models and Folders show cost; unset follows the layout (on in Cost). */
  showCost?: boolean;
};

/** Widgets that offer the Tall option. */
export const TALL_WIDGETS: ReadonlySet<ItemId> = new Set<ItemId>(['topChats', 'folders', 'tools', 'repoGraphs', 'recent']);
export const COST_WIDGETS: ReadonlySet<ItemId> = new Set<ItemId>(['models', 'folders']);

export const WIDGET_LABELS: Record<WidgetId, string> = {
  productivity: 'Productivity',
  timeByProject: 'Where your time went',
  agentsWorking: 'Working now',
  waitingOnYou: 'Waiting on you',
  costToday: 'Estimated cost',
  tokensToday: 'Tokens',
  liveStrip: 'Live activity',
  usageGraph: 'Usage, past year',
  costByDay: 'Cost and tokens per day',
  costByProject: 'Cost by project',
  models: 'By model',
  agentOutcomes: 'Agent results',
  folders: 'Busiest folders',
  agentTime: 'Agent working time',
  month: 'This month',
  topChats: 'Most expensive chats',
  hours: 'When agents work',
  tools: 'Tools agents use',
  cache: 'Prompt cache savings',
  repoGraphs: 'Commits per repo',
  stats: 'Chats finished and first reply',
  activity: 'Activity, last 2 hours',
  recent: 'Recent chats',
  today: 'Today',
  cloudAgents: 'Agents, local and cloud',
};

export const DEFAULT_SIZE: Record<WidgetId, WidgetSize> = {
  productivity: 3,
  timeByProject: 3,
  agentsWorking: 1,
  waitingOnYou: 1,
  costToday: 1,
  tokensToday: 1,
  liveStrip: 3,
  usageGraph: 3,
  costByDay: 2,
  costByProject: 2,
  models: 2,
  agentOutcomes: 2,
  folders: 2,
  agentTime: 1,
  month: 2,
  topChats: 2,
  hours: 2,
  tools: 2,
  cache: 2,
  repoGraphs: 3,
  stats: 3,
  activity: 3,
  recent: 2,
  today: 2,
  cloudAgents: 2,
};

/** Ranges each widget offers. Widgets not listed have no range picker. */
export const WIDGET_RANGES: Partial<Record<WidgetId, TileTimeRange[]>> = {
  productivity: ['today', 'days7', 'days30'],
  timeByProject: ['today', 'days7', 'days30'],
  costToday: ['today', 'days7', 'days30', 'days90', 'year', 'all'],
  tokensToday: ['today', 'days7', 'days30', 'days90', 'year', 'all'],
  costByDay: ['days7', 'days30', 'days90', 'year', 'all'],
  costByProject: ['today', 'days7', 'days30', 'days90', 'year', 'all'],
  models: ['today', 'days7', 'days30', 'days90', 'year', 'all'],
  agentOutcomes: ['today', 'days7', 'days30', 'days90', 'year', 'all'],
  folders: ['today', 'days7', 'days30', 'days90', 'year', 'all'],
  agentTime: ['today', 'days7', 'days30', 'days90', 'year', 'all'],
  topChats: ['today', 'days7', 'days30', 'days90', 'year', 'all'],
  hours: ['days7', 'days30', 'days90', 'year', 'all'],
  tools: ['today', 'days7', 'days30', 'days90', 'year', 'all'],
  cache: ['today', 'days7', 'days30', 'days90', 'year', 'all'],
};

export const DEFAULT_RANGE: Partial<Record<WidgetId, TileTimeRange>> = {
  productivity: 'days7',
  timeByProject: 'days7',
  costByDay: 'days30',
  costByProject: 'days30',
  models: 'days30',
  agentOutcomes: 'days30',
  folders: 'days30',
  agentTime: 'days7',
  topChats: 'days7',
  hours: 'days30',
  tools: 'days7',
  cache: 'days30',
};

export type Days7Metric = number | { total: number; byModel?: Record<string, number> };

export type HomeRangeMetrics = Partial<Record<IndicatorTileId, { days7: Days7Metric }>>;

/** Range choices of a layout item; custom charts have none. */
export const rangesOf = (id: ItemId): TileTimeRange[] | undefined => (WIDGET_RANGES as Record<string, TileTimeRange[] | undefined>)[id];

/** Widgets that read usage history and so can point at a data set. */
export const DATA_SET_WIDGETS: ReadonlySet<ItemId> = new Set<WidgetId>([
  'productivity', 'timeByProject', 'costToday', 'tokensToday', 'usageGraph', 'costByDay', 'costByProject', 'models',
  'agentOutcomes', 'folders', 'agentTime', 'month', 'topChats', 'hours', 'tools', 'cache',
]);
