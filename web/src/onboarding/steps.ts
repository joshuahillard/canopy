import type { ChatItem } from '../useSession.ts';

export interface StepLine { key: string; text: string; done: boolean; failed: boolean }
export type Outcome = 'running' | 'done' | 'failed';

/** Shortens a path to start at its Canopy folder, else its last two parts. */
export function shortPath(file: string): string {
  const parts = file.replace(/[\\]/g, '/').split('/').filter(Boolean);
  const at = parts.lastIndexOf('Canopy');
  return (at >= 0 ? parts.slice(at) : parts.slice(-2)).join('/');
}

function describe(name: string, input: unknown): string {
  const i = (input && typeof input === 'object' ? input : {}) as { file_path?: unknown; path?: unknown; command?: unknown };
  const file = typeof i.file_path === 'string' ? i.file_path : typeof i.path === 'string' ? i.path : '';
  if (name === 'Write') return file ? `Created ${shortPath(file)}` : 'Created a file';
  if (name === 'Edit' || name === 'MultiEdit') return file ? `Updated ${shortPath(file)}` : 'Updated a file';
  if (name === 'Bash') return typeof i.command === 'string' && /\bmkdir\b/.test(i.command) ? 'Made a folder' : 'Ran a command';
  return name;
}

export function stepsFrom(items: ChatItem[]): StepLine[] {
  const out: StepLine[] = [];
  for (const it of items) {
    if (it.kind === 'tool') out.push({ key: it.key, text: describe(it.name, it.input), done: it.result !== null, failed: !!it.result?.isError });
  }
  return out;
}

/** done on a successful result item; failed on an error item, a failed result, or an end with no result. */
export function outcomeFrom(items: ChatItem[], ended: boolean): Outcome {
  if (items.some((it) => it.kind === 'error' || (it.kind === 'result' && it.isError))) return 'failed';
  if (items.some((it) => it.kind === 'result')) return 'done';
  return ended ? 'failed' : 'running';
}
