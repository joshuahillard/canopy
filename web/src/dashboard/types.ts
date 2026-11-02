export const WIDGET_IDS = [
  'agentsWorking',
  'waitingOnYou',
  'tokensToday',
  'costToday',
  'chatsFinished',
  'medianFirstReply',
  'activity',
  'pulls',
  'changes',
] as const;

export type WidgetId = (typeof WIDGET_IDS)[number];
export type WidgetSize = 1 | 2 | 3;
export type TileTimeRange = 'today' | 'days7';

export type IndicatorTileId = Exclude<WidgetId, 'activity' | 'pulls' | 'changes'>;

export type DashboardItem = {
  id: WidgetId;
  size: WidgetSize;
  hidden: boolean;
  range?: TileTimeRange;
};

export const WIDGET_LABELS: Record<WidgetId, string> = {
  agentsWorking: 'Agents working now',
  waitingOnYou: 'Waiting on you',
  tokensToday: 'Tokens today',
  costToday: 'Cost today',
  chatsFinished: 'Chats finished',
  medianFirstReply: 'Median first reply',
  activity: 'Activity, last 2 hours',
  pulls: 'Pull requests',
  changes: 'What changed today',
};

export const DEFAULT_SIZE: Record<WidgetId, WidgetSize> = {
  agentsWorking: 1,
  waitingOnYou: 1,
  tokensToday: 1,
  costToday: 1,
  chatsFinished: 1,
  medianFirstReply: 1,
  activity: 3,
  pulls: 2,
  changes: 1,
};

export type Days7Metric = number | { total: number; byModel?: Record<string, number> };

export type HomeRangeMetrics = Partial<Record<IndicatorTileId, { days7: Days7Metric }>>;
