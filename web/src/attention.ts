import { useMemo } from 'react';
import type { State } from './shared';
import type { LiveSessionInfo } from './api';
import { mergeArchived, useArchivedKeys, useDeletedKeys } from './archive';
import { useInboxUnread } from './inbox/useInboxUnread';
import { useNotifications } from './notify/api';
import { attentionCount } from './notify/attentionModel';
import { mergeLive, type Row } from './sidebarRows';
import type { Automation } from './automations/model';

/** Chats waiting on the user: not a script run, not archived, not deleted. */
export const countWaiting = (rows: Row[], archivedKeys: Record<string, boolean>, deletedKeys: Record<string, boolean>): number =>
  rows.filter((r) => r.status === 'waiting' && !r.headless && !mergeArchived(r.key, r.archived, archivedKeys) && !deletedKeys[r.key]).length;

/** `total` is the sidebar Inbox badge: exactly the rows the Inbox Attention tab lists. `waiting` is chats waiting on the user, for the phone bar. */
export function useAttention(state: State, lives: LiveSessionInfo[], titles: Record<string, string>): { waiting: number; total: number } {
  const archivedKeys = useArchivedKeys();
  const deletedKeys = useDeletedKeys();
  useInboxUnread(); // seeds the GitHub and Linear seen state their tabs read
  const waiting = useMemo(() => countWaiting(mergeLive(state, lives, titles), archivedKeys, deletedKeys), [state, lives, titles, archivedKeys, deletedKeys]);
  const total = attentionCount(useNotifications().list);
  return { waiting, total };
}

/** A season needs a look when its last run status is failed or attention. */
export const seasonsNeedLook = (list: Pick<Automation, 'lastRun'>[]): boolean =>
  list.some((a) => ['failed', 'attention'].includes(a.lastRun?.status ?? ''));
