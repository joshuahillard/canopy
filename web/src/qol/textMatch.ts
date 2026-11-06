/** Lowercase one character at a time and keep any that change length (İ becomes two), so indexes stay valid. */
export const fold = (t: string) => [...t].map((c) => { const l = c.toLowerCase(); return l.length === c.length ? l : c; }).join('');

/** A match as [text index, offset] for its start and end, so one match can run across several texts. */
export interface Hit { start: [number, number]; end: [number, number] }

/** Every case-insensitive occurrence of needle in the texts read as one string, in order. */
export function findAcross(texts: string[], needle: string): Hit[] {
  const n = fold(needle);
  if (!n) return [];
  const hay = fold(texts.join(''));
  const starts: number[] = [];
  let at = 0;
  for (const t of texts) { starts.push(at); at += t.length; }
  const place = (pos: number, end: boolean): [number, number] => {
    for (let i = 0; i < texts.length; i++) {
      const lo = starts[i], hi = lo + texts[i].length;
      if (end ? pos > lo && pos <= hi : pos >= lo && pos < hi) return [i, pos - lo];
    }
    return [texts.length - 1, texts[texts.length - 1].length];
  };
  const out: Hit[] = [];
  for (let i = hay.indexOf(n); i >= 0; i = hay.indexOf(n, i + n.length)) out.push({ start: place(i, false), end: place(i + n.length, true) });
  return out;
}

const BLOCK = 'p,li,pre,blockquote,h1,h2,h3,h4,h5,h6,td,th,dt,dd,div';

/** Ranges for every match of q under root. Text in one block is read as one string, so a phrase split by bold or code still matches. */
export function findTextRanges(root: HTMLElement, q: string): Range[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement?.closest('.sr-only,[aria-hidden="true"],button svg') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  const groups: Node[][] = [];
  let block: Element | null | undefined;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const b = node.parentElement?.closest(BLOCK) ?? null;
    if (!groups.length || b !== block) groups.push([]);
    block = b;
    groups[groups.length - 1].push(node);
  }
  const out: Range[] = [];
  for (const nodes of groups) {
    for (const h of findAcross(nodes.map((n) => n.textContent ?? ''), q)) {
      const r = new Range();
      r.setStart(nodes[h.start[0]], h.start[1]);
      r.setEnd(nodes[h.end[0]], h.end[1]);
      out.push(r);
    }
  }
  return out;
}
