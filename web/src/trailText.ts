import type { HookEvent, Trail } from './shared';

export interface TrailText { ts: string; kind: string; text: string; captureLimited?: boolean }

/** Rebuild the conversation from saved events without the reducer's 200-row and text limits. */
export function savedTrail(events: HookEvent[]): (Trail & { captureLimited?: boolean })[] {
  let iteration = 0;
  return events.flatMap((event): (Trail & { captureLimited?: boolean })[] => {
    const base = { ts: event.ts, iteration, tool_name: event.tool_name, tool_use_id: event.tool_use_id };
    switch (event.event) {
      case 'UserPromptSubmit':
        iteration++;
        return [{ ...base, iteration, kind: 'ask', text: /^\s*<(command-|local-command|system-reminder|bash-)/.test(event.prompt ?? '') ? 'Continuing' : event.prompt ?? '' }];
      case 'AssistantText': return [{ ...base, kind: 'say', text: event.text ?? '', captureLimited: event.text?.length === 2000 }];
      case 'Stop': return [{ ...base, kind: 'message', text: event.last_assistant_message ?? '' }];
      case 'Notification': return [{ ...base, kind: 'message', text: event.message ?? '' }];
      case 'PreToolUse': {
        const input = event.tool_input as Record<string, unknown> | undefined;
        const summary = input?.description ?? input?.command ?? input?.file_path ?? input?.pattern;
        const tool: Trail = { ...base, kind: 'tool', text: typeof summary === 'string' ? summary : event.tool_name ?? '' };
        return event.tool_name === 'Agent' || event.tool_name === 'Task'
          ? [tool, { ...base, kind: 'dispatch', text: typeof input?.prompt === 'string' ? input.prompt : '' }]
          : [tool];
      }
      default: return [];
    }
  });
}

export function completeTrail(trail: Trail[], events: HookEvent[], texts: Map<string, string>) {
  const saved = savedTrail(events);
  const known = new Set(saved.map(t => `${t.ts}:${t.kind}:${t.tool_use_id ?? ''}`));
  const latest = trail.filter(t => (!t.agent_id || t.kind === 'dispatch') && !known.has(`${t.ts}:${t.kind}:${t.tool_use_id ?? ''}`));
  return fullTrailText([...saved, ...latest].sort((a, b) => a.ts.localeCompare(b.ts)), texts);
}

/** Prefer the longest saved copy of each reply and remove its duplicate Stop entry.
 * The Stop hook can be stamped before the tailer's copy of the same reply, so match within the whole turn.
 * The tailer can also lag a turn or more; a Stop entry that found no copy in its own turn takes the first later copy. */
export function fullTrailText<T extends TrailText>(trail: T[], full: Map<string, string>): T[] {
  const expanded = trail.map(t => t.kind === 'say' ? { ...t, text: full.get(t.ts) ?? t.text } : { ...t });
  const same = (a: string, b: string) => a.startsWith(b) || b.startsWith(a);
  const keepLonger = (keep: T, copy: T) => {
    if (copy.text.trim().length <= keep.text.trim().length) return;
    keep.text = copy.text;
    keep.captureLimited = false;
  };
  const drop = new Set<T>();
  let unmatched: T[] = [];
  let turn: T[] = [];
  const settle = () => {
    const said: T[] = [];
    for (const t of turn) {
      const text = t.text.trim();
      if (t.kind !== 'say' || !text) continue;
      const stop = unmatched.find(m => same(m.text.trim(), text));
      if (!stop) { said.push(t); continue; }
      keepLonger(stop, t);
      unmatched = unmatched.filter(m => m !== stop);
      drop.add(t);
    }
    for (const t of turn) {
      const text = t.text.trim();
      if (t.kind !== 'message' || !text) continue;
      const copy = said.find(s => same(s.text.trim(), text));
      if (!copy) { unmatched.push(t); continue; }
      keepLonger(copy, t);
      drop.add(t);
    }
    turn = [];
  };
  for (const t of expanded) {
    if (t.kind === 'ask') settle();
    turn.push(t);
  }
  settle();
  return expanded.filter(t => !drop.has(t));
}

/** Label an Agent dispatch with the first readable description; never a raw tool id. Falls back to the prompt's first line. */
export function dispatchTask(candidates: unknown[], prompt = ''): string {
  for (const c of candidates) {
    const s = typeof c === 'string' ? c.trim() : '';
    if (s && !/^toolu_/i.test(s) && s !== 'Agent' && s !== 'Task') return s;
  }
  const line = prompt.split('\n').map(l => l.trim()).find(l => l && !/^Reason:/i.test(l));
  return line ? (line.length > 80 ? `${line.slice(0, 79)}…` : line) : 'Worker task';
}
