export const NAV_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'];

/**
 * Card to focus after an arrow, Home or End key. `cols` holds the visible card ids of each list in order.
 * Left and right skip empty lists and keep the row, clamped to the target list's length.
 */
export function focusTarget(cols: string[][], cardId: string, key: string): string | null {
  const li = cols.findIndex((c) => c.includes(cardId));
  if (li < 0) return null;
  const col = cols[li];
  const ci = col.indexOf(cardId);
  if (key === 'ArrowUp') return col[ci - 1] ?? null;
  if (key === 'ArrowDown') return col[ci + 1] ?? null;
  if (key === 'Home') return ci > 0 ? col[0] : null;
  if (key === 'End') return ci < col.length - 1 ? col[col.length - 1] : null;
  const dir = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0;
  if (!dir) return null;
  for (let i = li + dir; i >= 0 && i < cols.length; i += dir) {
    if (cols[i].length) return cols[i][Math.min(ci, cols[i].length - 1)];
  }
  return null;
}

/** Card to focus after `cardId` leaves its list: the next card, else the previous one, else null. */
export function focusAfterRemove(cols: string[][], cardId: string): string | null {
  const col = cols.find((c) => c.includes(cardId));
  if (!col) return null;
  const i = col.indexOf(cardId);
  return col[i + 1] ?? col[i - 1] ?? null;
}
