export const WIDGET_IDS = [
  'agentsWorking',
  'waitingOnYou',
  'costToday',
  'tokensToday',
  'stats',
  'activity',
  'recent',
  'today',
] as const;

export type WidgetId = (typeof WIDGET_IDS)[number];
/** 1 = quarter row, 2 = half row, 3 = full row. */
export type WidgetSize = 1 | 2 | 3;
export type TileTimeRange = 'today' | 'days7';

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
  costToday: 'Cost today',
  tokensToday: 'Tokens today',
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
  stats: 3,
  activity: 3,
  recent: 2,
  today: 2,
};

export type Days7Metric = number | { total: number; byModel?: Record<string, number> };

export type HomeRangeMetrics = Partial<Record<IndicatorTileId, { days7: Days7Metric }>>;
