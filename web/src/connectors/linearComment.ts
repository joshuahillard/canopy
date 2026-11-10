const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const NEXT = /^next( steps?| actions?)?\s*[:.-]\s*/i;

/** The comment Canopy proposes: a TL;DR from the reply's first paragraph, the next action when the reply names one, and where it came from. */
export function linearComment({ reply, title, date }: { reply?: string; title?: string; date: Date }): string {
  const text = (reply ?? '').replace(/```[\s\S]*?```/g, '').replace(/^#+\s*/gm, '').replace(/\*\*/g, '').trim();
  const first = text.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).find(Boolean) ?? '';
  const tldr = first.length > 280 ? `${first.slice(0, 277).trimEnd()}...` : first;
  const next = text.split('\n').map((l) => l.replace(/^[-*]\s*/, '').trim()).find((l) => NEXT.test(l))?.replace(NEXT, '') ?? '';
  return [`TL;DR: ${tldr}`, 'Status: ', `Next action: ${next}`, `Grounding: Canopy chat "${title?.trim() || 'untitled'}", ${day(date)}`].join('\n');
}
