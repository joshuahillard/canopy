export interface TrailText { ts: string; kind: string; text: string }

/** The reducer clips trail text to 500 chars; full text comes from AssistantText events by ts. A Stop "message" duplicates the final "say", so it is dropped when a say starts with it. */
export function fullTrailText<T extends TrailText>(trail: T[], full: Map<string, string>): T[] {
  const said = trail.filter(t => t.kind === 'say').map(t => (full.get(t.ts) ?? t.text).trim());
  return trail.flatMap(t => {
    if (t.kind === 'say') return [{ ...t, text: full.get(t.ts) ?? t.text }];
    if (t.kind !== 'message') return [t];
    const text = t.text.trim();
    return said.some(s => s === text || s.startsWith(text)) ? [] : [t];
  });
}
