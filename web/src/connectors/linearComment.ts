const NEXT = /^next( steps?| actions?)?\s*[:.-]\s*/i;

/** The fallback when the drafted comment fails: the status shape, with the last reply's first paragraph under Done and its next step under Open. */
export function linearComment({ reply, date }: { reply?: string; date: Date }): string {
  const text = (reply ?? '').replace(/```[\s\S]*?```/g, '').replace(/^#+\s*/gm, '').replace(/\*\*/g, '').trim();
  const first = text.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, ' ').trim()).find(Boolean) ?? '';
  const done = first.length > 280 ? `${first.slice(0, 277).trimEnd()}...` : first;
  const next = text.split('\n').map((l) => l.replace(/^[-*]\s*/, '').trim()).find((l) => NEXT.test(l))?.replace(NEXT, '') ?? '';
  return [`Status ${date.getMonth() + 1}/${date.getDate()}.`, '', 'Done:', `- ${done}`, ...(next ? ['', 'Open:', `- ${next}`] : [])].join('\n');
}
