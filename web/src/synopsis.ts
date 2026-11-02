import type { Session } from './shared';

export function cleanTitle(ask: string | null | undefined): string {
  const t = (ask ?? '').trimStart();
  if (!t.trim()) return 'New session';
  if (t.startsWith('<')) return 'Continuing';
  const s = t.replace(/\s+/g, ' ').trim();
  return s.length > 80 ? `${s.slice(0, 79)}…` : s;
}

const SYNOPSIS_MAX = 36;

// Tools whose step text is a short description; Read, Edit and search steps carry a path or pattern instead.
const DESCRIBED = new Set(['Bash', 'PowerShell', 'Agent', 'Task']);

/** A chat with no prompt (a headless or scheduled run) is named by what it did first: its first described step, else the
 *  first sentence of its first reply, cut at a word so it fits one list line. */
export function sessionTitle(s: Pick<Session, 'ask' | 'trail'>): string {
  if (s.ask?.trim()) return cleanTitle(s.ask);
  const own = s.trail.filter((t) => !t.agent_id && t.text?.trim());
  const step = own.find((t) => t.kind === 'tool' && DESCRIBED.has(t.tool_name ?? ''))?.text
    ?? own.find((t) => t.kind === 'say' || t.kind === 'message')?.text.split(/(?<=[.!?])\s/)[0];
  const text = step?.replace(/[`*#>]/g, '').replace(/\s+/g, ' ').trim().replace(/[.:;,]+$/, '');
  if (!text) return 'New session';
  if (text.length <= SYNOPSIS_MAX) return text;
  const at = text.slice(0, SYNOPSIS_MAX + 1).lastIndexOf(' ');
  return (at > 0 ? text.slice(0, at) : text.slice(0, SYNOPSIS_MAX)).replace(/[\s,;:.-]+$/, '');
}
