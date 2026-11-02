import type { BoardCard, BoardJson, BoardList } from './api';

const cardKeys = (lists: BoardList[]) => {
  const seen = new Map<string, number>();
  const keys = new Map<BoardCard, string>();
  for (const l of lists) for (const c of l.cards) {
    const n = seen.get(c.text) ?? 0;
    seen.set(c.text, n + 1);
    keys.set(c, `${n}\u0000${c.text}`);
  }
  return keys;
};

function matchLists(base: BoardList[], server: BoardList[]) {
  const key = (ls: BoardList[]) => {
    const seen = new Map<string, number>();
    return ls.map((l) => { const n = seen.get(l.title) ?? 0; seen.set(l.title, n + 1); return `${n}\u0000${l.title}`; });
  };
  const sk = key(server);
  const used = new Set<number>();
  const out = new Map<string, number>();
  key(base).forEach((k, i) => { const j = sk.indexOf(k); if (j >= 0) { out.set(base[i].id, j); used.add(j); } });
  base.forEach((b, i) => { if (!out.has(b.id) && i < server.length && !used.has(i)) { out.set(b.id, i); used.add(i); } });
  return out;
}

export function mergeBoards(base: BoardJson, local: BoardJson, server: BoardJson): { board: BoardJson; dropped: number } {
  if (JSON.stringify(base) === JSON.stringify(local)) return { board: server, dropped: 0 };
  let dropped = 0;
  const lists: BoardList[] = server.lists.map((l) => ({ ...l, cards: l.cards.map((c) => ({ ...c })) }));
  const listMatch = matchLists(base.lists, server.lists);
  const listById = new Map<string, BoardList>();
  for (const [id, j] of listMatch) listById.set(id, lists[j]);

  const baseKeys = cardKeys(base.lists);
  const serverCardByKey = new Map<string, BoardCard>();
  const serverKeys = cardKeys(server.lists);
  server.lists.forEach((l, i) => l.cards.forEach((c, k) => serverCardByKey.set(serverKeys.get(c)!, lists[i].cards[k])));
  const cardById = new Map<string, BoardCard>();
  const baseCard = new Map<string, { card: BoardCard; list: BoardList; prev: string | null }>();
  const localCardIds = new Set(local.lists.flatMap((l) => l.cards.map((c) => c.id)));
  for (const l of base.lists) l.cards.forEach((c, i) => {
    const prev = l.cards.slice(0, i).filter((p) => localCardIds.has(p.id)).pop();
    baseCard.set(c.id, { card: c, list: l, prev: prev?.id ?? null });
    const s = serverCardByKey.get(baseKeys.get(c)!);
    if (s) { s.id = c.id; cardById.set(c.id, s); }
  });
  const remove = (c: BoardCard) => { for (const l of lists) { const i = l.cards.indexOf(c); if (i >= 0) l.cards.splice(i, 1); } };

  const localLists = new Map(local.lists.map((l) => [l.id, l]));
  for (const b of base.lists) {
    const r = listById.get(b.id);
    const l = localLists.get(b.id);
    if (!l) {
      if (!r) continue;
      if (r.cards.every((c) => baseCard.has(c.id))) lists.splice(lists.indexOf(r), 1), listById.delete(b.id);
      else dropped++;
      continue;
    }
    if (!r) { if (l.title !== b.title || l.complete !== b.complete) dropped++; continue; }
    r.id = l.id;
    if (l.title !== b.title) { if (r.title === b.title) r.title = l.title; else dropped++; }
    if (l.complete !== b.complete) { if (r.complete === b.complete) r.complete = l.complete; else dropped++; }
  }
  local.lists.forEach((l, i) => {
    if (base.lists.some((b) => b.id === l.id)) return;
    const created = { ...l, cards: [] };
    const prev = listById.get(local.lists[i - 1]?.id);
    lists.splice(prev ? lists.indexOf(prev) + 1 : 0, 0, created);
    listById.set(l.id, created);
  });

  for (const [id, { card }] of baseCard) {
    if (localCardIds.has(id)) continue;
    const s = cardById.get(id);
    if (s && s.text === card.text) remove(s), cardById.delete(id);
    else dropped++;
  }

  for (const l of local.lists) l.cards.forEach((c, i) => {
    const prevId = l.cards[i - 1]?.id ?? null;
    const b = baseCard.get(c.id);
    const prevBase = l.cards.slice(0, i).filter((p) => baseCard.has(p.id)).pop()?.id ?? null;
    let r = cardById.get(c.id);
    if (b) {
      if (!r) { if (c.text !== b.card.text || c.checked !== b.card.checked) dropped++; return; }
      if (c.text !== b.card.text) { if (r.text === b.card.text) r.text = c.text; else dropped++; }
      if (c.checked !== b.card.checked) { if (r.checked === b.card.checked) r.checked = c.checked; else dropped++; }
      if (b.list.id === l.id && b.prev === prevBase) return;
    }
    const target = listById.get(l.id);
    if (!target) { dropped++; return; }
    if (r) remove(r);
    else { r = { ...c }; cardById.set(c.id, r); }
    const prev = prevId ? cardById.get(prevId) : undefined;
    const at = prevId === null ? 0 : prev && target.cards.includes(prev) ? target.cards.indexOf(prev) + 1 : target.cards.length;
    target.cards.splice(at, 0, r);
  });

  const tracked = local.lists.map((l) => listById.get(l.id)).filter((l): l is BoardList => !!l && lists.includes(l));
  const slots = lists.map((l, i) => (tracked.includes(l) ? i : -1)).filter((i) => i >= 0);
  slots.forEach((s, k) => { lists[s] = tracked[k]; });

  return { board: { ...server, lists }, dropped };
}
