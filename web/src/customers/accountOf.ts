import { inFolder } from '../projects/folder.ts';

export interface ChatAccount { key: string; folder: string }

/** Longest account folder that equals cwd or is a parent of it, or null. */
export function accountOf(accounts: ChatAccount[], cwd?: string | null): ChatAccount | null {
  if (!cwd) return null;
  let best: ChatAccount | null = null;
  for (const a of accounts) if (inFolder(cwd, a.folder) && (!best || a.folder.length > best.folder.length)) best = a;
  return best;
}
