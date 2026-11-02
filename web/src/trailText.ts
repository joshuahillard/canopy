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
        return [{ ...base, iteration, kind: 'ask', text: event.prompt?.trimStart().startsWith('<') ? 'Continuing' : event.prompt ?? '' }];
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

/** Prefer the longest saved copy of each reply and remove its duplicate Stop entry. */
export function fullTrailText<T extends TrailText>(trail: T[], full: Map<string, string>): T[] {
  const expanded = trail.map(t => t.kind === 'say' ? { ...t, text: full.get(t.ts) ?? t.text } : { ...t });
  let said: T[] = [];
  return expanded.flatMap(t => {
    if (t.kind === 'ask') said = [];
    if (t.kind === 'say') { said.push(t); return [t]; }
    if (t.kind !== 'message') return [t];
    const text = t.text.trim();
    const duplicate = said.find(s => text && s.text.trim() && (s.text.trim().startsWith(text) || text.startsWith(s.text.trim())));
    if (!duplicate) return [t];
    if (text.length > duplicate.text.trim().length) {
      duplicate.text = t.text;
      duplicate.captureLimited = false;
    }
    return [];
  });
}
