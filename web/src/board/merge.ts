import type { BoardCard, BoardJson, BoardList } from './api';
import { appendArchive, archivedCards, removeArchived } from './archive.ts';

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

/** Texts in a that are not in b, by occurrence. */
const minus = (a: string[], b: string[]) => { const left = [...b]; return a.filter((t) => { const i = left.indexOf(t); if (i < 0) return true; left.splice(i, 1); return false; }); };

/** Base list id -> server list index: unique titles, then duplicate titles by shared cards, then in order of appearance, then leftovers by position. */
function matchLists(base: BoardList[], server: BoardList[]) {
  const count = (ls: BoardList[], t: string) => ls.filter((l) => l.title === t).length;
  const out = new Map<string, number>();
  const used = new Set<number>();
  const pair = (i: number, j: number) => { if (!out.has(base[i].id) && !used.has(j)) { out.set(base[i].id, j); used.add(j); } };
  base.forEach((b, i) => { if (count(base, b.title) === 1 && count(server, b.title) === 1) pair(i, server.findIndex((s) => s.title === b.title)); });
  const same: [number, number, number][] = [];
  const texts = (l: BoardList) => l.cards.map((c) => c.text);
  base.forEach((b, i) => server.forEach((s, j) => { if (s.title === b.title) same.push([texts(b).length - minus(texts(b), texts(s)).length, i, j]); }));
  [...same].sort((x, y) => y[0] - x[0]).forEach(([score, i, j]) => { if (score) pair(i, j); });
  same.forEach(([, i, j]) => pair(i, j));
  base.forEach((_, i) => { if (i < server.length) pair(i, i); });
  return out;
}

/** Archive text after a merge: server's archive plus items local archived, minus items local restored, by occurrence. */
function mergeArchive(base: BoardJson, local: BoardJson, server: BoardJson) {
  if (local.archive === base.archive) return server.archive;
  if (server.archive === base.archive) return local.archive;
  const [b, l, s] = [base, local, server].map((x) => archivedCards(x).map((c) => c.text));
  // Local archived cards past the base ones, each with its own checkbox, less any the server also added.
  const take = (from: string[]) => (c: { text: string }) => { const i = from.indexOf(c.text); if (i < 0) return true; from.splice(i, 1); return false; };
  const added = archivedCards(local).filter(take([...b])).filter(take(minus(s, b)));
  return appendArchive(removeArchived(server.archive, minus(minus(b, l), minus(b, s))), added);
}

export function mergeBoards(base: BoardJson, local: BoardJson, server: BoardJson): { board: BoardJson; dropped: number } {
  if (JSON.stringify(base) === JSON.stringify(local)) return { board: server, dropped: 0 };
  let dropped = 0;
  const lists: BoardList[] = server.lists.map((l) => ({ ...l, cards: l.cards.map((c) => ({ ...c })) }));
  // Each server prose line remembers the cards below it, so local adds and moves above it keep it with the same card.
  const below = new Map(lists.map((l) => [l, (l.extraAt ?? []).map((n) => (n == null ? [] : l.cards.slice(n)))]));
  const listMatch = matchLists(base.lists, server.lists);
  const listById = new Map<string, BoardList>();
  for (const [id, j] of listMatch) listById.set(id, lists[j]);

  // Base cards pair with server cards of the same text in the paired list first, then anywhere (a card Obsidian moved), by occurrence.
  const copyOf = new Map(server.lists.flatMap((l, i) => l.cards.map((c, k) => [c, lists[i].cards[k]] as const)));
  const free = new Set(copyOf.keys());
  const serverOf = new Map<BoardCard, BoardCard>();
  const take = (c: BoardCard, pool: BoardCard[]) => { const s = pool.find((x) => free.has(x) && x.text === c.text); if (s) { free.delete(s); serverOf.set(c, copyOf.get(s)!); } };
  for (const b of base.lists) { const j = listMatch.get(b.id); if (j !== undefined) for (const c of b.cards) take(c, server.lists[j].cards); }
  const everywhere = server.lists.flatMap((l) => l.cards);
  for (const b of base.lists) for (const c of b.cards) if (!serverOf.has(c)) take(c, everywhere);
  const cardById = new Map<string, BoardCard>();
  const baseCard = new Map<string, { card: BoardCard; list: BoardList; prev: string | null }>();
  const localCardIds = new Set(local.lists.flatMap((l) => l.cards.map((c) => c.id)));
  for (const l of base.lists) l.cards.forEach((c, i) => {
    const prev = l.cards.slice(0, i).filter((p) => localCardIds.has(p.id)).pop();
    baseCard.set(c.id, { card: c, list: l, prev: prev?.id ?? null });
    const s = serverOf.get(c);
    if (s) { s.id = c.id; cardById.set(c.id, s); }
  });
  const remove = (c: BoardCard) => { for (const l of lists) { const i = l.cards.indexOf(c); if (i >= 0) l.cards.splice(i, 1); } };

  const localLists = new Map(local.lists.map((l) => [l.id, l]));
  for (const b of base.lists) {
    const r = listById.get(b.id);
    const l = localLists.get(b.id);
    if (!l) {
      if (!r) continue;
      if (r.cards.every((c) => baseCard.get(c.id)?.list === b) && JSON.stringify(r.extra ?? []) === JSON.stringify(b.extra ?? [])) lists.splice(lists.indexOf(r), 1), listById.delete(b.id);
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

  const baseOrder = base.lists.map((l) => l.id).filter((id) => localLists.has(id));
  const localOrder = local.lists.map((l) => l.id).filter((id) => base.lists.some((b) => b.id === id));
  if (baseOrder.join() !== localOrder.join()) {
    const tracked = local.lists.map((l) => listById.get(l.id)).filter((l): l is BoardList => !!l && lists.includes(l));
    const slots = lists.map((l, i) => (tracked.includes(l) ? i : -1)).filter((i) => i >= 0);
    slots.forEach((s, k) => { lists[s] = tracked[k]; });
  }

  for (const l of lists) {
    const cs = below.get(l);
    if (cs?.length) l.extraAt = cs.map((b) => b.map((c) => l.cards.indexOf(c)).find((i) => i >= 0) ?? null);
  }
  let settings = server.settings;
  if (local.settings !== base.settings) { if (server.settings === base.settings) settings = local.settings; else dropped++; }
  return { board: { ...server, lists, archive: mergeArchive(base, local, server), settings }, dropped };
}

/** Target board with ids taken from source wherever a list title or card text matches by occurrence, so a later merge sees shared ids. */
export function adoptIds(target: BoardJson, source: BoardJson): BoardJson {
  const listIds = new Map<string, string>();
  const seenL = new Map<string, number>();
  for (const l of source.lists) { const n = seenL.get(l.title) ?? 0; seenL.set(l.title, n + 1); listIds.set(`${n}0000${l.title}`, l.id); }
  const srcKeys = cardKeys(source.lists);
  const cardIds = new Map<string, string>();
  for (const [c, k] of srcKeys) cardIds.set(k, c.id);
  const tgtKeys = cardKeys(target.lists);
  seenL.clear();
  return { ...target, lists: target.lists.map((l) => {
    const n = seenL.get(l.title) ?? 0; seenL.set(l.title, n + 1);
    return { ...l, id: listIds.get(`${n}0000${l.title}`) ?? l.id, cards: l.cards.map((c) => ({ ...c, id: cardIds.get(tgtKeys.get(c)!) ?? c.id })) };
  }) };
}

/** Prose slots as they were in prev follow the card below them into next: that card's new index, or the next surviving card's, else the end of the list. */
export function anchorProse(prev: BoardJson, next: BoardJson): BoardJson {
  const before = new Map(prev.lists.map((l) => [l.id, l]));
  let changed = false;
  const lists = next.lists.map((l) => {
    const p = before.get(l.id);
    if (!p?.extraAt?.some((n) => n != null) || JSON.stringify(p.extra ?? []) !== JSON.stringify(l.extra ?? [])) return l;
    const at = new Map(l.cards.map((c, i) => [c.id, i]));
    const extraAt = p.extraAt.map((n) => (n == null ? null : p.cards.slice(n).map((c) => at.get(c.id)).find((i) => i != null) ?? null));
    if (extraAt.every((n, i) => n === l.extraAt?.[i])) return l;
    changed = true;
    return { ...l, extraAt };
  });
  return changed ? { ...next, lists } : next;
}

/** Next board (a fresh server parse or a merge result) with local ids, so React keys and focus stay with each card.
 * Lists: own id while the title matches, then title, then most shared card texts. Cards: own id while the text matches,
 * then text in the paired list, then text anywhere (a moved card); by occurrence. Anything left gets an id no other item holds,
 * so a server id counter that restarted can never hand one card another card's node. */
export function keepIds(local: BoardJson, next: BoardJson): BoardJson {
  const claim = <T extends { id: string }>(ls: T[], ns: T[], passes: ((n: T, free: Set<T>) => T | undefined)[]) => {
    const free = new Set(ls);
    const out = new Map<T, string>();
    for (const pass of passes) for (const n of ns) {
      if (out.has(n)) continue;
      const m = pass(n, free);
      if (m) { free.delete(m); out.set(n, m.id); }
    }
    const taken = new Set([...ls.map((x) => x.id), ...out.values()]);
    for (const n of ns) {
      if (out.has(n)) continue;
      let id = n.id;
      for (let k = 1; taken.has(id); k++) id = `${n.id}.${k}`;
      taken.add(id); out.set(n, id);
    }
    return out;
  };
  const byId = <T extends { id: string }>(xs: T[]) => new Map(xs.map((x) => [x.id, x]));
  const localLists = byId(local.lists);
  const texts = (l: BoardList) => l.cards.map((c) => c.text);
  const shared = (a: BoardList, b: BoardList) => texts(a).length - minus(texts(a), texts(b)).length;
  // Ties on shared cards go to the local list nearest the new list's place.
  const dist = (l: BoardList, n: BoardList) => Math.abs(local.lists.indexOf(l) - next.lists.indexOf(n));
  const best = (n: BoardList, ls: BoardList[]) => ls.map((l) => [shared(l, n), l] as const).sort((x, y) => y[0] - x[0] || dist(x[1], n) - dist(y[1], n));
  const listIds = claim(local.lists, next.lists, [
    (n, free) => { const l = localLists.get(n.id); return l && free.has(l) && l.title === n.title ? l : undefined; },
    (n, free) => best(n, [...free].filter((l) => l.title === n.title))[0]?.[1],
    (n, free) => best(n, [...free]).filter(([k]) => k > 0)[0]?.[1],
  ]);
  const localCards = local.lists.flatMap((l) => l.cards);
  const cardsById = byId(localCards);
  const home = new Map(next.lists.flatMap((l) => l.cards.map((c) => [c, localLists.get(listIds.get(l)!)] as const)));
  const cardIds = claim(localCards, next.lists.flatMap((l) => l.cards), [
    (n, free) => { const c = cardsById.get(n.id); return c && free.has(c) && c.text === n.text ? c : undefined; },
    (n, free) => home.get(n)?.cards.find((c) => free.has(c) && c.text === n.text),
    (n, free) => [...free].find((c) => c.text === n.text),
  ]);
  return { ...next, lists: next.lists.map((l) => ({ ...l, id: listIds.get(l)!, cards: l.cards.map((c) => ({ ...c, id: cardIds.get(c)! })) })) };
}
