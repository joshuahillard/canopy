import type { UsageRange } from './usageMath';

export const WIDGET_IDS = [
  'agentsWorking',
  'waitingOnYou',
  'costToday',
  'tokensToday',
  'liveStrip',
  'usageGraph',
  'costByDay',
  'models',
  'agentOutcomes',
  'folders',
  'agentTime',
  'repoGraphs',
  'stats',
  'activity',
  'recent',
  'today',
] as const;

export type WidgetId = (typeof WIDGET_IDS)[number];
/** 1 = quarter row, 2 = half row, 3 = full row. */
export type WidgetSize = 1 | 2 | 3;
export type TileTimeRange = UsageRange;

export type IndicatorTileId = Extract<WidgetId, 'agentsWorking' | 'waitingOnYou' | 'costToday' | 'tokensToday'>;

export type DashboardItem = {
  id: WidgetId;
  size: WidgetSize;
  hidden: boolean;
  range?: TileTimeRange;
};

export const WIDGET_LABELS: Record<WidgetId, string> = {
  agentsWorking: 'Working now',
  waitingOnYou: 'Waiting on you',
  costToday: 'Estimated cost',
  tokensToday: 'Tokens',
  liveStrip: 'Live activity',
  usageGraph: 'Usage, past year',
  costByDay: 'Cost and tokens per day',
  models: 'By model',
  agentOutcomes: 'Agent results',
  folders: 'Busiest folders',
  agentTime: 'Agent working time',
  repoGraphs: 'Commits per repo',
  stats: 'Chats finished and first reply',
  activity: 'Activity, last 2 hours',
  recent: 'Recent chats',
  today: 'Today',
};

export const DEFAULT_SIZE: Record<WidgetId, WidgetSize> = {
  agentsWorking: 1,
  waitingOnYou: 1,
  costToday: 1,
  tokensToday: 1,
  liveStrip: 3,
  usageGraph: 3,
  costByDay: 2,
  models: 2,
  agentOutcomes: 2,
  folders: 2,
  agentTime: 1,
  repoGraphs: 3,
  stats: 3,
  activity: 3,
  recent: 2,
  today: 2,
};

/** Ranges each widget offers. Widgets not listed have no range picker. */
export const WIDGET_RANGES: Partial<Record<WidgetId, TileTimeRange[]>> = {
  costToday: ['today', 'days7', 'days30', 'days90', 'year'],
  tokensToday: ['today', 'days7', 'days30', 'days90', 'year'],
  costByDay: ['days7', 'days30', 'days90'],
  models: ['today', 'days7', 'days30', 'days90', 'year'],
  agentOutcomes: ['today', 'days7', 'days30', 'days90', 'year'],
  folders: ['today', 'days7', 'days30', 'days90', 'year'],
  agentTime: ['today', 'days7', 'days30', 'days90', 'year'],
};

export const DEFAULT_RANGE: Partial<Record<WidgetId, TileTimeRange>> = {
  costByDay: 'days30',
  models: 'days30',
  agentOutcomes: 'days30',
  folders: 'days30',
  agentTime: 'days7',
};

export type Days7Metric = number | { total: number; byModel?: Record<string, number> };

export type HomeRangeMetrics = Partial<Record<IndicatorTileId, { days7: Days7Metric }>>;
