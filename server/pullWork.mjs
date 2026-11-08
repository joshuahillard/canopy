// Pull work: a card dragged into a project board's Next column starts a chat in that project once the board's
// working limit has room, and moves to the working column. The board's auto sync then moves it with its chat.
import { chatKeysOf } from "./autoBoards.mjs";
import { engineOf } from "./claudeAdapter.mjs";

export const DEFAULT_LIMIT = 2;
const NEXT = /^(next|next up|up next|ready)$/i;
const WORKING = /doing|progress|active|working/i;

const canopyCfg = (settings) => { try { return JSON.parse(settings ?? "").canopy ?? {}; } catch { return {}; } };
const label = (t) => String(t).replace(/[\r\n]+/g, " ").replace(/[[\]()]/g, "").trim().slice(0, 90) || "Card";

/** The list with the role from board settings, else the first list whose title matches. */
const roleList = (lists, names, re) => (Array.isArray(names) && names.length && lists.find((l) => names.includes(l.title))) || lists.find((l) => re.test(l.title.trim()));

/** A chat uses a slot while it starts, runs a turn, or waits on a permission. */
const using = (s) => s.status === "starting" || s.busy || s.pending?.length > 0;

/**
 * One board, changed in place. sessions: Canopy's own chats (sessions.list()). start({ prompt, title }) -> chat id.
 * Returns true when the board changed.
 */
export function pullBoard(board, sessions, start, origin) {
  const cfg = canopyCfg(board.settings);
  if (cfg.pull === false) return false;
  let changed = false;
  // A Claude chat's hooks name it host:session id; once that id is known the card links it, so auto sync treats the card as the chat's own.
  // ponytail: a hook event that lands before the CLI reports its session id gets its own card for one tick; fix by passing the id at spawn.
  const byId = new Map(sessions.map((s) => [s.id, s]));
  for (const l of board.lists) l.cards = l.cards.map((c) => {
    const text = c.text.replace(/\?chat=live%3A([\w-]+)\)/g, (m, id) => {
      const s = byId.get(id);
      return s?.claudeSessionId && engineOf(s.model) === "claude" ? `?chat=${encodeURIComponent(`${s.host}:${s.claudeSessionId}`)})` : m;
    });
    if (text === c.text) return c;
    changed = true;
    return { ...c, text };
  });

  let next = roleList(board.lists, cfg.nextUp, NEXT);
  const working = roleList(board.lists, cfg.active, WORKING);
  if (!working) return changed;
  if (!next) {
    next = { id: `lpull-${Date.now().toString(36)}`, title: "Next", complete: false, cards: [], extra: [], extraAt: [] };
    board.lists.splice(board.lists.indexOf(working), 0, next);
    return true;
  }
  const keys = new Map(sessions.flatMap((s) => [[`live:${s.id}`, s], ...(s.claudeSessionId ? [[`${s.host}:${s.claudeSessionId}`, s]] : [])]));
  const busy = new Set(board.lists.filter((l) => !l.complete).flatMap((l) => l.cards.flatMap((c) => chatKeysOf(c.text).map((k) => keys.get(k)).filter((s) => s && using(s)))));
  let room = Math.max(1, Number(cfg.wip?.[working.title]) || DEFAULT_LIMIT) - busy.size;
  for (const card of [...next.cards]) {
    if (room <= 0) break;
    if (card.checked || !card.text.trim() || chatKeysOf(card.text).length) continue;
    const prompt = card.text.trim();
    const title = label(prompt.split("\n")[0]);
    let id;
    try { id = start({ prompt, title }); } catch (e) { console.error(`pull work: ${title}:`, e.message); break; }
    next.cards = next.cards.filter((c) => c !== card);
    working.cards.push({ ...card, text: `${card.text}\n[${title}](${origin}/?chat=${encodeURIComponent(`live:${id}`)})` });
    room--;
    changed = true;
  }
  return changed;
}
