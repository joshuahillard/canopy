/** The chat list's order: oldest started chat at the top, new chats at the bottom, ties by key. Activity never moves a chat. */
export const byStart = <T extends { key: string; started: number }>(rows: T[]): T[] =>
  [...rows].sort((a, b) => a.started - b.started || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
