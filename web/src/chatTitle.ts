import type { LiveSessionInfo } from './api';
import type { State } from './shared';
import { mergeLive } from './sidebarRows';
import { chatLabel, rowKeyOf } from './shell';

/** Title for the open chat from the same mergeLive row the sidebar and tabs use. */
export const openChatTitle = (activeKey: string, state: State, lives: LiveSessionInfo[], titles: Record<string, string>): string => {
  const rowKey = rowKeyOf(activeKey, lives, state.sessions);
  const row = mergeLive(state, lives, titles).find((r) => r.key === rowKey);
  return chatLabel(row, state.sessions[rowKey]?.ask);
};
