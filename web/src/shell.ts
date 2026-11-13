import { chatAliases, openTabFor } from './chatKeys';
import { cleanTitle, plainChatTitle } from './sessions';

type Lives = Parameters<typeof chatAliases>[1];
type Hooks = Parameters<typeof chatAliases>[2];

/** The key a chat's sidebar row and hook session use: its hook key once the first hook has arrived, else the key it was opened under. */
export const rowKeyOf = (key: string, lives: Lives, sessions: Hooks): string =>
  chatAliases(key, lives, sessions).find((k) => sessions[k]) ?? key;

/** A tab's and the window's title: the sidebar row's title (renames first), then the first ask. */
export const chatLabel = (row: { title: string } | undefined, ask: string | null | undefined): string => {
  const titled = row?.title.trim();
  if (titled) return plainChatTitle(titled);
  return ask?.trim() ? cleanTitle(ask) : 'New chat';
};

export type ProjectPick = { project: string; root: string };
const samePath = (a: string | null | undefined, b: string) => (a ?? '').replace(/\\/g, '/') === b.replace(/\\/g, '/');

/** Project picks from the chat menu that the server's rows do not show yet. A pick the server now carries is dropped,
 *  so a later move made in another window or on another PC shows. Returns the same object when nothing is dropped. */
export function unconfirmedPicks(picks: Record<string, ProjectPick>, rows: { key: string; project: string; root?: string | null }[]) {
  const done = rows.filter((r) => picks[r.key] && r.project === picks[r.key].project && samePath(r.root, picks[r.key].root));
  if (!done.length) return picks;
  const rest = { ...picks };
  for (const r of done) delete rest[r.key];
  return rest;
}

/** Tabs after opening a chat: automated (headless) chats never get a tab, and a chat with a tab under any alias keeps that one. */
export function addTab(tabs: string[], key: string, lives: Lives, sessions: Hooks): string[] {
  if ((sessions as Record<string, { headless?: boolean }>)[rowKeyOf(key, lives, sessions)]?.headless) return tabs;
  return openTabFor(tabs, key, lives, sessions) ? tabs : [...tabs, key];
}

/** Drops headless chats and later alias duplicates of an earlier tab. Returns the same array when nothing changes. */
export function pruneTabs(tabs: string[], lives: Lives, sessions: Hooks): string[] {
  const out: string[] = [];
  for (const t of tabs) if (addTab(out, t, lives, sessions) !== out) out.push(t);
  return out.length === tabs.length ? tabs : out;
}

export type CloseMode = 'this' | 'others' | 'right' | 'left' | 'all';

/** The tab keys a context-menu close removes. */
export function tabsToClose(tabs: string[], key: string, mode: CloseMode): string[] {
  const i = tabs.indexOf(key);
  if (mode === 'all') return tabs;
  if (i < 0) return [];
  if (mode === 'this') return [key];
  if (mode === 'others') return tabs.filter((t) => t !== key);
  return mode === 'right' ? tabs.slice(i + 1) : tabs.slice(0, i);
}
