import type { NotifyItem } from './types';

/** What the Inbox opens on: Now and Today items. FYI items sit behind a toggle, so they never count. */
export const needsYou = (items: NotifyItem[], gone: string[] = []): NotifyItem[] =>
  items.filter((i) => i.urgency !== 'fyi' && !gone.includes(i.dedupeKey));

/** The one number on the sidebar Inbox badge and the Attention tab label: exactly the rows the default view lists. */
export const attentionCount = (list: { items: NotifyItem[] } | null | undefined): number => (list ? needsYou(list.items).length : 0);
