import { inFolder } from './folder.ts';

export interface ForemanAccount { key: string; folder: string; open?: number; blocked?: number }
export type WorkspaceAnswer = { workspace: false } | { workspace: true; root: string; accounts: ForemanAccount[] };
export interface PickerRow { section: 'Recent' | 'All'; key: string; folder: string; note: string; root?: boolean }

const DAY = 86_400_000;

/** "3 open", or "3 open · 1 blocked"; empty when the server sent no counts. */
export function countsNote(a: { open?: number; blocked?: number }): string {
  if (a.open === undefined) return '';
  return `${a.open} open${a.blocked ? ` · ${a.blocked} blocked` : ''}`;
}

/** "Last chat today", "Last chat 3 days ago" or "No chats yet". */
export function lastChatNote(updated: string | null, now = Date.now()): string {
  if (!updated) return 'No chats yet';
  const day = (t: number) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
  const days = Math.round((day(now) - day(Date.parse(updated))) / DAY);
  return `Last chat ${days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`}`;
}

/** Recent holds up to 3 accounts with Canopy chats, newest first. All starts with the workspace root, then every account A to Z.
 *  A query keeps only accounts whose name contains it, drops Recent and the root row, and lists the matches under All. */
export function pickerRows(root: string, accounts: ForemanAccount[], sessions: Array<{ cwd: string; updated: string }>, query: string, now = Date.now()): PickerRow[] {
  const last = (folder: string) => sessions.filter((s) => inFolder(s.cwd, folder)).reduce<string | null>((m, s) => (!m || s.updated > m ? s.updated : m), null);
  const rows = accounts.map((a) => ({ a, at: last(a.folder) }));
  const row = (section: PickerRow['section'], r: { a: ForemanAccount; at: string | null }): PickerRow => ({ section, key: r.a.key, folder: r.a.folder, note: [lastChatNote(r.at, now), countsNote(r.a)].filter(Boolean).join(' · ') });
  const q = query.trim().toLowerCase();
  if (q) return rows.filter((r) => r.a.key.toLowerCase().includes(q)).map((r) => row('All', r));
  const recent = rows.filter((r) => r.at).sort((x, y) => y.at!.localeCompare(x.at!)).slice(0, 3);
  return [...recent.map((r) => row('Recent', r)),
    { section: 'All', key: 'All accounts (workspace root)', folder: root, note: 'Start in the workspace root', root: true },
    ...rows.map((r) => row('All', r))];
}
