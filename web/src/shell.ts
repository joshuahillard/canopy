import { chatAliases } from './chatKeys';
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
