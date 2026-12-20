// One notification as GET /api/notify returns it: events that share a dedupeKey merged into one item.
export type Urgency = 'now' | 'today' | 'fyi';
export const URGENCIES: Urgency[] = ['now', 'today', 'fyi'];

export type NotifyActionId = 'open' | 'snooze' | 'done' | 'rerun' | 'fix' | 'draft';
/** `approval` marks a connected write (reply, status change, mark read at the source): it opens a draft Josh approves, never a direct send. */
export interface NotifyAction { id: NotifyActionId; label: string; approval?: boolean }

export interface NotifyItem {
  dedupeKey: string;
  source: string;
  sourceId: string;
  /** Every source that reported this key, first seen first. */
  sources: string[];
  urgency: Urgency;
  title: string;
  body: string;
  link: string;
  actions: NotifyAction[];
  createdAt: string;
  expiresAt: string | null;
  read: boolean;
  /** How many events were merged into this item. */
  count: number;
}

export interface NotifyList { items: NotifyItem[]; counts: Record<Urgency, number>; snoozed: number }

export type NotifyStateOp = 'read' | 'unread' | 'done' | 'undone' | 'snooze' | 'unsnooze';
