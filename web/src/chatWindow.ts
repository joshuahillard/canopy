/** Windowing for a long chat list: which rows to mount for a scroll position. */
export const WINDOW_MIN = 60;
export const ROW_ESTIMATE = 96;

export interface WindowInput {
  keys: string[];
  /** Measured row heights (with spacing) by key; unmeasured rows use `estimate`. */
  heights: ReadonlyMap<string, number>;
  /** Scroll offset and viewport height, in the list's own coordinates. */
  top: number;
  height: number;
  overscan?: number;
  /** Rows that stay mounted wherever they are: focused, menu open, renaming. */
  forced?: ReadonlySet<string>;
  estimate?: number;
}

export function windowRows(i: WindowInput): { indices: number[]; offsets: number[] } {
  const est = i.estimate ?? ROW_ESTIMATE;
  const over = i.overscan ?? 8;
  const n = i.keys.length;
  const offsets = new Array<number>(n + 1);
  offsets[0] = 0;
  for (let k = 0; k < n; k++) offsets[k + 1] = offsets[k] + (i.heights.get(i.keys[k]) ?? est);
  let start = 0;
  while (start < n && offsets[start + 1] <= i.top) start++;
  let end = start;
  while (end < n && offsets[end] < i.top + i.height) end++;
  const from = Math.max(0, start - over);
  const to = Math.min(n, end + over);
  const picked = new Set<number>();
  for (let k = from; k < to; k++) picked.add(k);
  if (i.forced?.size) for (let k = 0; k < n; k++) if (i.forced.has(i.keys[k])) picked.add(k);
  return { indices: [...picked].sort((a, b) => a - b), offsets };
}
