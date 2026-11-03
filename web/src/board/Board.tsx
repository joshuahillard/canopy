import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Archive, ChevronLeft, ChevronRight, ExternalLink, KanbanSquare, Plus, Search, Settings2, X } from 'lucide-react';
import type { State } from '../shared';
import { Button } from '../ui/buttons';
import { Menu, type MenuEntry } from '../ui/Menu';
import { PageHeader } from '../ui/PageHeader';
import { useReducedMotionLive } from '../ui/motion';
import { readSettings } from '../Settings';
import { formatKeys, resolveBindings } from '../shortcuts';
import { COMMAND_EVENT } from '../useShortcuts';
import { obsidianUrl, useVault } from '../vault/store';
import { BoardConflict, boardTitle, createBoard, getBoardFile, listBoards, newId, putBoardFile, type BoardCard, type BoardFile, type BoardJson, type BoardList, type BoardSummary } from './api';
import { cardLabel, parseCardLinks, parseCardMeta } from './cardText';
import { archiveCards, archivedCards, restoreArchived } from './archive';
import { ArchivePanel } from './ArchivePanel';
import { CardDetail } from './CardDetail';
import { LinkVault } from './LinkVault';
import { adoptIds, anchorProse, keepIds, mergeBoards } from './merge';
import { modelLabel } from './Card';
import { focusAfterRemove, focusTarget, NAV_KEYS } from './nav';
import { Column, type DropTarget } from './Column';
import { clearCardTarget, clearFocusRequest, openBoard, useBoardRoute } from './route';

type Drag = { kind: 'card'; cardId: string; fromList: string } | { kind: 'column'; listId: string };
type ColDrop = { listId: string; side: 'before' | 'after' };
const NONE = '__none';
const POLL_MS = 5000;
const RETRY_MS = [2000, 5000, 10000];

const contentKey = (b: BoardJson) => JSON.stringify([b.archive, b.lists.map((l) => [l.title, l.complete, l.cards.map((c) => [c.text, c.checked])])]);
/** A card's name for announcements: its shown title or link label, never raw markdown. */
const nameOf = (c?: BoardCard) => (c && cardLabel(c.text)) || 'card';
const folderOf = (cwd: string | null) => cwd?.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? null;

function moveCard(board: BoardJson, cardId: string, to: DropTarget): BoardJson {
  const from = board.lists.find((l) => l.cards.some((c) => c.id === cardId));
  const card = from?.cards.find((c) => c.id === cardId);
  if (!from || !card) return board;
  let index = to.index;
  if (from.id === to.listId && from.cards.indexOf(card) < index) index -= 1;
  const lists = board.lists.map((l) => {
    const cards = l.id === from.id ? l.cards.filter((c) => c.id !== cardId) : [...l.cards];
    if (l.id === to.listId) cards.splice(Math.max(0, Math.min(index, cards.length)), 0, from.id === to.listId ? card : { ...card, checked: l.complete });
    return { ...l, cards };
  });
  return { ...board, lists };
}

function moveList(board: BoardJson, listId: string, drop: ColDrop): BoardJson {
  const from = board.lists.findIndex((l) => l.id === listId);
  let at = board.lists.findIndex((l) => l.id === drop.listId);
  if (from < 0 || at < 0 || listId === drop.listId) return board;
  if (drop.side === 'after') at += 1;
  if (from < at) at -= 1;
  const lists = [...board.lists];
  const [l] = lists.splice(from, 1);
  lists.splice(at, 0, l);
  return { ...board, lists };
}

export function Board({ state, now, onOpenChat }: { state: State; now: number; onOpenChat: (key: string) => void }) {
  const vault = useVault();
  const route = useBoardRoute();
  const reduced = useReducedMotionLive();
  const [boards, setBoards] = useState<BoardSummary[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [file, setFile] = useState<BoardFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Undo for the last archive or delete, offered only while the open board is the very object that change produced.
  // Any later edit, Obsidian reload, conflict merge or board switch replaces that object and retires the undo.
  const [undo, setUndo] = useState<{ text: string; keys: string; path: string | null; before: BoardJson; after: BoardJson } | null>(null);
  const toastEl = useRef<HTMLDivElement>(null);
  // The toast stays while the pointer or focus is on it, so a keyboard user can reach Undo.
  useEffect(() => {
    if (!undo) return;
    let t = 0;
    const tick = () => { const el = toastEl.current; if (el && (el.matches(':hover') || el.contains(document.activeElement))) t = window.setTimeout(tick, 1000); else setUndo(null); };
    t = window.setTimeout(tick, 8000);
    return () => window.clearTimeout(t);
  }, [undo]);
  const [addReq, setAddReq] = useState<{ listId: string; n: number } | null>(null);
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle');
  // Each message gets a fresh node, so the same words twice are read twice; it clears after 7 s so a stale line is not read again later.
  const [said, setSaid] = useState({ text: '', n: 0 });
  const setAnnounce = useCallback((text: string) => setSaid((s) => ({ text, n: s.n + 1 })), []);
  useEffect(() => {
    if (!said.text) return;
    const t = window.setTimeout(() => setSaid((s) => ({ ...s, text: '' })), 7000);
    return () => window.clearTimeout(t);
  }, [said]);
  const focusHeading = useRef(false);
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [grab, setGrab] = useState<{ cardId: string; origin: BoardJson } | null>(null);
  const [dropAt, setDropAt] = useState<DropTarget | null>(null);
  const [colDrop, setColDrop] = useState<ColDrop | null>(null);
  const [colBusy, setColBusy] = useState<Record<string, boolean>>({});
  const [filter, setFilter] = useState({ machine: '', model: '', folder: '', tag: '', q: '' });
  const drag = useRef<Drag | null>(null);
  const dirty = useRef<BoardJson | null>(null);
  /** Last board content the server is known to hold, the base for merging an Obsidian change. */
  const base = useRef<BoardJson | null>(null);
  const inflight = useRef(false);
  const retries = useRef(0);
  const retryTimer = useRef<number | undefined>(undefined);
  const fileRef = useRef<BoardFile | null>(null);
  fileRef.current = file;
  const grabRef = useRef(grab);
  grabRef.current = grab;
  const pathRef = useRef<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);

  const vaultReady = Boolean(vault.path) && vault.ok;
  const path = useMemo(() => {
    if (!boards) return null;
    if (route.path) return route.path;
    if (shown && boards.some((b) => b.path === shown)) return shown;
    if (vault.defaultBoard && boards.some((b) => b.path === vault.defaultBoard)) return vault.defaultBoard;
    return boards[0]?.path ?? null;
  }, [boards, route.path, vault.defaultBoard, shown]);
  pathRef.current = path;
  useEffect(() => { if (file) setShown(file.path); }, [file?.path]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshBoards = useCallback(async () => {
    try { setBoards(await listBoards()); setListError(null); } catch (e) { setListError((e as Error).message); setBoards([]); }
  }, []);

  useEffect(() => { if (vaultReady) void refreshBoards(); else setBoards(null); }, [vaultReady, refreshBoards]);

  useEffect(() => {
    if (!path) { setFile(null); return; }
    let live = true;
    setFile(null); setFileError(null); setGrab(null); setEditingId(null); setDetailId(null); setArchiveOpen(false); dirty.current = null;
    const ac = new AbortController();
    getBoardFile(path, ac.signal).then((f) => { if (live && pathRef.current === path) { base.current = f.board; setFile(f); } }, (e: Error) => { if (live) setFileError(e.message); });
    return () => { live = false; ac.abort(); };
  }, [path]);

  // A palette card hit opens that card's drawer once its board has loaded.
  useEffect(() => {
    if (!route.card || !file || file.path !== route.path) return;
    // The hit's position came from the file on disk; local edits may have moved cards, so match by text.
    const { list, card, text } = route.card;
    const at = file.board.lists[list]?.cards[card];
    const id = at?.text === text ? at.id : file.board.lists.flatMap((l) => l.cards).find((c) => c.text === text)?.id;
    if (id) setDetailId(id);
    clearCardTarget();
  }, [route.card, route.path, file]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 5000);
    return () => window.clearTimeout(t);
  }, [notice]);

  // Runs once the given board has rendered; an earlier render or a board that replaced it never consumes it.
  const afterRender = useRef<{ board: BoardJson; run: () => void } | null>(null);
  useEffect(() => {
    const req = afterRender.current;
    if (!req || file?.board !== req.board) return;
    afterRender.current = null; req.run();
  }, [file]);
  /** Puts a server copy on screen. If that drops focus from a card (Obsidian edited, moved or deleted it), focus goes back to
   * the same card, else the card shown at its place in its list, else the last card above it, else the list's Add card, once it renders.
   * Focus on a list control (Obsidian renamed the list past its id, or deleted it) goes to the same control in the list now at that place.
   * A list that lost its id is found at its place among the lists, else the last list. */
  const replaceFile = useCallback((next: BoardFile) => {
    // Focus in an open menu counts as focus on its trigger, since a reload that remounts the list removes the menu too.
    const f0 = document.activeElement as HTMLElement | null;
    const menu = f0?.closest<HTMLElement>('[role=menu][id]');
    const a = (menu && document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(menu.id)}"]`)) || f0;
    const el = a?.closest<HTMLElement>('[data-card-id]');
    const col = a?.closest<HTMLElement>('.bd-col[data-list-id]');
    const cols = () => [...document.querySelectorAll<HTMLElement>('.bd-page .bd-col[data-list-id]')];
    const shown = (c: Element | null | undefined) => [...(c?.querySelectorAll<HTMLElement>('[data-card-id]') ?? [])];
    const tools = (c: Element | null | undefined) => [...(c?.querySelectorAll<HTMLElement>('.bd-col-head button, .bd-col-foot button') ?? [])];
    const at = el ? shown(col).indexOf(el) : -1;
    const tool = !el && a ? tools(col).indexOf(a) : -1;
    const colAt = col ? cols().indexOf(col) : -1;
    fileRef.current = next;
    setFile(next);
    if (!el && tool < 0) return;
    const cardId = el?.dataset.cardId;
    const listId = col?.dataset.listId;
    afterRender.current = { board: next.board, run: () => {
      const f = document.activeElement;
      if (f && f !== document.body && f.isConnected) return;
      const all = cols();
      const list = all.find((c) => c.dataset.listId === listId) ?? all[colAt] ?? all.at(-1) ?? null;
      const cards = shown(list);
      const to = (cardId ? document.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(cardId)}"]`) ?? cards[Math.min(at, cards.length - 1)] : tools(list)[tool])
        ?? list?.querySelector<HTMLElement>('.bd-col-add') ?? document.querySelector<HTMLElement>('.bd-page h1');
      if (to?.tagName === 'H1') to.tabIndex = -1;
      to?.focus();
    } };
  }, []);

  const flush = useCallback(async () => {
    const f = fileRef.current;
    if (inflight.current || !dirty.current || !f) return;
    window.clearTimeout(retryTimer.current);
    inflight.current = true;
    const board = dirty.current;
    dirty.current = null;
    setSaving('saving');
    let again = true;
    try {
      const res = await putBoardFile(f.path, f.version, board);
      retries.current = 0;
      const cur = fileRef.current;
      if (cur && cur.path === res.path && pathRef.current === res.path) {
        base.current = board;
        const keepLocal = dirty.current || grabRef.current || drag.current || contentKey(cur.board) === contentKey(res.board);
        replaceFile({ ...cur, version: res.version, mtime: res.mtime, board: keepLocal ? cur.board : keepIds(cur.board, res.board) });
      }
      setSaving('saved');
    } catch (e) {
      if (pathRef.current !== f.path) { dirty.current = null; setSaving('idle'); }
      else if (e instanceof BoardConflict) {
        // Rebase the newest local edits onto the Obsidian copy.
        const local = fileRef.current?.board ?? board;
        const { board: m, dropped } = mergeBoards(base.current ?? e.current.board, local, e.current.board);
        const merged = keepIds(local, m);
        base.current = adoptIds(e.current.board, merged);
        dirty.current = contentKey(merged) === contentKey(e.current.board) ? null : merged;
        replaceFile({ ...e.current, board: merged });
        setNotice(dropped ? `Board changed in Obsidian. ${dropped} of your edits clashed and were skipped.` : 'Board changed in Obsidian. Merged your edits.');
      } else {
        dirty.current = dirty.current ?? board;
        const wait = RETRY_MS[Math.min(retries.current, RETRY_MS.length - 1)];
        retries.current += 1;
        again = false;
        retryTimer.current = window.setTimeout(() => void flush(), wait);
        setSaving('failed');
      }
    } finally {
      inflight.current = false;
      if (again && dirty.current) void flush();
    }
  }, []);
  useEffect(() => () => window.clearTimeout(retryTimer.current), []);
  const retryNow = () => { retries.current = 0; void flush(); };

  /** Optimistic local update plus queued save. Prose keeps its card from `from` (default the shown board); null keeps the edit's own slots. */
  const commit = useCallback((edit: BoardJson, from: BoardJson | null = fileRef.current?.board ?? null) => {
    const next = from ? anchorProse(from, edit) : edit;
    setFile((cur) => (cur ? { ...cur, board: next } : cur));
    dirty.current = next;
    void flush();
    return next;
  }, [flush]);

  const busy = Boolean(editingId || detailId || archiveOpen || grab || drag.current || dropAt || creating || Object.values(colBusy).some(Boolean));
  useEffect(() => {
    if (!path || !file) return;
    const ac = new AbortController();
    const tick = async () => {
      if (document.visibilityState !== 'visible' || busy || inflight.current || dirty.current) return;
      try {
        const res = await getBoardFile(path, ac.signal);
        const cur = fileRef.current;
        if (pathRef.current !== path || res.path !== path || !cur || cur.path !== path) return;
        if (res.version !== cur.version && !inflight.current && !dirty.current && !grabRef.current && !drag.current) {
          const next = { ...res, board: keepIds(cur.board, res.board) };
          base.current = next.board;
          replaceFile(next);
        }
        void refreshBoards();
      } catch { /* aborted, or next tick retries */ }
    };
    const id = window.setInterval(tick, POLL_MS);
    return () => { window.clearInterval(id); ac.abort(); };
  }, [path, file !== null, busy, refreshBoards]); // eslint-disable-line react-hooks/exhaustive-deps

  const board = file?.board ?? null;

  // Filters: sessions linked from cards.
  const cardLinks = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const l of board?.lists ?? []) for (const c of l.cards) {
      const links = parseCardLinks(c.text);
      m.set(c.id, [...links.chats.map((x) => x.key), ...links.agents.map((x) => x.key)]);
    }
    return m;
  }, [board]);
  const options = useMemo(() => {
    const machines = new Set<string>(), models = new Set<string>(), folders = new Set<string>(), tags = new Set<string>();
    for (const l of board?.lists ?? []) for (const c of l.cards) for (const t of parseCardMeta(c.text, '').tags) tags.add(t);
    for (const keys of cardLinks.values()) for (const k of keys) {
      const s = state.sessions[k];
      if (!s) continue;
      machines.add(s.host);
      const ml = modelLabel(s.model); if (ml) models.add(ml);
      const f = folderOf(s.cwd); if (f) folders.add(f);
    }
    const sorted = (s: Set<string>) => [...s].sort((a, b) => a.localeCompare(b));
    return { machines: sorted(machines), models: sorted(models), folders: sorted(folders), tags: sorted(tags) };
  }, [board, cardLinks, state]);
  const visible = useMemo(() => {
    const out = new Set<string>();
    const q = filter.q.trim().toLowerCase();
    const want = (v: string, get: (k: string) => string | null, keys: string[]) => {
      if (!v) return true;
      if (v === NONE) return keys.length === 0;
      return keys.some((k) => get(k) === v);
    };
    for (const l of board?.lists ?? []) for (const c of l.cards) {
      const keys = (cardLinks.get(c.id) ?? []).filter((k) => state.sessions[k]);
      const linked = cardLinks.get(c.id) ?? [];
      const text = `${c.text} ${keys.map((k) => state.sessions[k].ask ?? '').join(' ')}`.toLowerCase();
      if (q && !text.includes(q)) continue;
      if (filter.tag) { const tags = parseCardMeta(c.text, '').tags; if (filter.tag === NONE ? tags.length > 0 : !tags.includes(filter.tag)) continue; }
      if (!want(filter.machine, (k) => state.sessions[k].host, filter.machine === NONE ? linked : keys)) continue;
      if (!want(filter.model, (k) => modelLabel(state.sessions[k].model), filter.model === NONE ? linked : keys)) continue;
      if (!want(filter.folder, (k) => folderOf(state.sessions[k].cwd), filter.folder === NONE ? linked : keys)) continue;
      out.add(c.id);
    }
    return out;
  }, [board, cardLinks, filter, state]);

  // Card edits.
  const updateList = (listId: string, fn: (l: BoardList) => BoardList | null) => {
    if (!board) return;
    commit({ ...board, lists: board.lists.flatMap((l) => { if (l.id !== listId) return [l]; const n = fn(l); return n ? [n] : []; }) });
  };
  const addCard = (listId: string, text: string) => updateList(listId, (l) => ({ ...l, cards: [...l.cards, { id: newId(), text, checked: l.complete }] }));
  const editEnd = (listId: string, cardId: string, text: string | null) => {
    setEditingId(null);
    if (text === null) return;
    if (!text) updateList(listId, (l) => ({ ...l, cards: l.cards.filter((c) => c.id !== cardId) }));
    else updateList(listId, (l) => ({ ...l, cards: l.cards.map((c) => (c.id === cardId ? { ...c, text } : c)) }));
  };
  const toggleCard = (listId: string, cardId: string) => {
    const card = board?.lists.find((l) => l.id === listId)?.cards.find((c) => c.id === cardId);
    updateList(listId, (l) => ({ ...l, cards: l.cards.map((c) => (c.id === cardId ? { ...c, checked: !c.checked } : c)) }));
    if (card) setAnnounce(`Marked ${nameOf(card)} ${card.checked ? 'not done' : 'done'}.`);
  };
  /** Commits a change the toast and the board.undo key can take back. */
  const undoable = (toast: string, said: string, before: BoardJson, next: BoardJson) => {
    const after = commit(next);
    const keys = resolveBindings(readSettings().bindings)['board.undo'];
    setAnnounce(keys ? `${said} ${formatKeys(keys)} undoes it.` : said);
    setUndo({ text: toast, keys, path, before, after });
  };
  /** When one card leaves and focus would fall to the page, focus the next card, else the previous, else the list's Add card. */
  const keepFocus = (cardId: string) => {
    if (!board) return;
    const listId = board.lists.find((l) => l.cards.some((c) => c.id === cardId))?.id;
    const to = focusAfterRemove(board.lists.map((l) => l.cards.filter((c) => visible.has(c.id)).map((c) => c.id)), cardId);
    window.setTimeout(() => {
      const a = document.activeElement;
      if (a && a !== document.body && a.isConnected) return;
      const card = to && document.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(to)}"]`);
      (card || document.querySelector<HTMLElement>(`.bd-col[data-list-id="${CSS.escape(listId ?? '')}"] .bd-col-add`))?.focus();
    });
  };
  const deleteCard = (listId: string, cardId: string) => {
    if (!board) return;
    keepFocus(cardId);
    const title = nameOf(board.lists.find((l) => l.id === listId)?.cards.find((c) => c.id === cardId));
    undoable('Deleted 1 card.', `Deleted ${title}.`, board, { ...board, lists: board.lists.map((l) => (l.id === listId ? { ...l, cards: l.cards.filter((c) => c.id !== cardId) } : l)) });
  };
  const setCardText = (listId: string, cardId: string, text: string) => updateList(listId, (l) => ({ ...l, cards: l.cards.map((c) => (c.id === cardId ? { ...c, text } : c)) }));
  const archive = (ids: string[], what: string) => {
    if (!board || !ids.length) return;
    if (ids.length === 1) keepFocus(ids[0]);
    undoable(`Archived ${ids.length === 1 ? '1 card' : `${ids.length} cards`}.`, `Archived ${what}.`, board, archiveCards(board, ids));
  };
  const undoLast = () => {
    // A grabbed card owns focus and its own Escape; Undo waits until it drops, as Ctrl+Z does.
    if (!undo || grab || undo.path !== path || undo.after !== board) return;
    const back = undo.before.lists.flatMap((l) => l.cards).filter((c) => !board.lists.some((l) => l.cards.some((x) => x.id === c.id)));
    const restored = commit(undo.before, null); setUndo(null);
    setAnnounce(back.length === 1 ? `Restored ${nameOf(back[0])}.` : back.length ? `Restored ${back.length} cards.` : 'Undone.');
    // After the restored cards render, focus the first one the filters show, else the board heading, so focus never falls to the page.
    // Ctrl+Z arrives through a window event, so React renders after a plain timeout would run.
    afterRender.current = { board: restored, run: () => {
      const el = back.map((c) => document.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(c.id)}"]`)).find(Boolean) ?? document.querySelector<HTMLElement>('.bd-page h1');
      if (el?.tagName === 'H1') el.tabIndex = -1;
      el?.focus();
    } };
  };
  // C adds a card to the list holding focus (else the first list); Mod+Z undoes the last archive or delete.
  // An open menu keeps its own keys.
  const onCommand = useRef<(id: string) => void>(() => {});
  onCommand.current = (id) => {
    if (!board || grab || document.querySelector('[role="menu"],[role="listbox"]')) return;
    if (id === 'board.undo') undoLast();
    if (id === 'board.addCard' && board.lists.length) {
      const at = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-list-id]')?.dataset.listId;
      const listId = board.lists.some((l) => l.id === at) ? at! : board.lists[0].id;
      setAddReq((r) => ({ listId, n: (r?.n ?? 0) + 1 }));
    }
  };
  useEffect(() => {
    const on = (e: Event) => onCommand.current((e as CustomEvent<{ id?: string }>).detail?.id ?? '');
    window.addEventListener(COMMAND_EVENT, on);
    return () => window.removeEventListener(COMMAND_EVENT, on);
  }, []);
  const archived = useMemo(() => (board ? archivedCards(board) : []), [board]);
  const detail = useMemo(() => {
    if (!board || !detailId) return null;
    for (const l of board.lists) { const c = l.cards.find((x) => x.id === detailId); if (c) return { card: c, listId: l.id }; }
    return null;
  }, [board, detailId]);
  const addList = () => {
    if (!board) return;
    const n = board.lists.length + 1;
    commit({ ...board, lists: [...board.lists, { id: newId(), title: `List ${n}`, complete: false, cards: [] }] });
  };

  // Keyboard drag.
  useEffect(() => {
    if (!grab) return;
    document.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(grab.cardId)}"]`)?.focus();
  }, [grab, board]);

  const cardKey = (listId: string, cardId: string, e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!board) return;
    const li = board.lists.findIndex((l) => l.id === listId);
    const list = board.lists[li];
    const ci = list.cards.findIndex((c) => c.id === cardId);
    const title = nameOf(list.cards[ci]);
    if (e.key === ' ') {
      e.preventDefault();
      if (!grab) { setGrab({ cardId, origin: board }); setAnnounce(`Picked up ${title}. Arrow keys move it, Space drops, Escape cancels.`); }
      else { setGrab(null); if (contentKey(grab.origin) !== contentKey(board)) commit(board); setAnnounce(`Dropped ${title} in ${list.title}, position ${ci + 1} of ${list.cards.length}.`); }
      return;
    }
    if (e.key === 'Enter' && !grab) { e.preventDefault(); setDetailId(cardId); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && !grab) { e.preventDefault(); deleteCard(listId, cardId); return; }
    if (!grab && NAV_KEYS.includes(e.key) && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      e.preventDefault();
      const to = focusTarget(board.lists.map((l) => l.cards.filter((c) => visible.has(c.id)).map((c) => c.id)), cardId, e.key);
      if (to) document.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(to)}"]`)?.focus();
      return;
    }
    if (!grab || !e.key.startsWith('Arrow')) return;
    e.preventDefault();
    // Positions count only visible cards, then map back to full-list indexes.
    const seen = (l: BoardList) => l.cards.filter((c) => visible.has(c.id) || c.id === cardId);
    const vis = seen(list);
    const vi = vis.findIndex((c) => c.id === cardId);
    const at = (l: BoardList, v: number) => { const s = seen(l).filter((c) => c.id !== cardId); return v < s.length ? l.cards.indexOf(s[v]) : l.cards.length; };
    let to: DropTarget | null = null;
    if (e.key === 'ArrowUp' && vi > 0) to = { listId, index: list.cards.indexOf(vis[vi - 1]) };
    if (e.key === 'ArrowDown' && vi < vis.length - 1) to = { listId, index: list.cards.indexOf(vis[vi + 1]) + 1 };
    if (e.key === 'ArrowLeft' && li > 0) to = { listId: board.lists[li - 1].id, index: at(board.lists[li - 1], vi) };
    if (e.key === 'ArrowRight' && li < board.lists.length - 1) to = { listId: board.lists[li + 1].id, index: at(board.lists[li + 1], vi) };
    if (!to) return;
    // Each preview step re-anchors prose from the grab origin, so the shown board is always consistent for any commit.
    const next = anchorProse(grab.origin, moveCard(board, cardId, to));
    setFile((cur) => (cur ? { ...cur, board: next } : cur));
    const tl = next.lists.find((l) => l.id === to!.listId)!;
    setAnnounce(`${title} moved to ${tl.title}, position ${tl.cards.findIndex((c) => c.id === cardId) + 1} of ${tl.cards.length}.`);
  };

  /** After an action re-renders a card in another list, focus falls to the page; put it back on the card.
   * `always` also overrides a restored opener, for a drawer that the palette opened. */
  const refocusCard = (id: string, always = false) => setTimeout(() => {
    const a = document.activeElement;
    if (always || !a || a === document.body) document.querySelector<HTMLElement>(`[data-card-id="${CSS.escape(id)}"]`)?.focus();
  });

  // The app shortcut layer takes Escape at window capture, so cancel a keyboard move there too.
  useEffect(() => {
    if (!grab) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || (document.activeElement as HTMLElement | null)?.dataset?.cardId !== grab.cardId) return;
      e.preventDefault();
      setFile((cur) => (cur ? { ...cur, board: grab.origin } : cur));
      setGrab(null);
      setAnnounce('Move cancelled.');
      refocusCard(grab.cardId);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [grab]);

  // Pointer drag.
  const clearDrag = () => { drag.current = null; setDropAt(null); setColDrop(null); };
  const cardDragStart = (listId: string, cardId: string, e: DragEvent) => {
    drag.current = { kind: 'card', cardId, fromList: listId };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', cardId);
  };
  const columnDragStart = (listId: string, e: DragEvent) => {
    drag.current = { kind: 'column', listId };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', listId);
    e.stopPropagation();
  };
  const dragOverCards = (listId: string, e: DragEvent, el: HTMLDivElement) => {
    const d = drag.current;
    if (!d || d.kind !== 'card' || !board) return;
    e.preventDefault(); e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    const list = board.lists.find((l) => l.id === listId)!;
    let index = list.cards.length;
    for (const slot of el.querySelectorAll<HTMLElement>('.bd-slot')) {
      const r = slot.getBoundingClientRect();
      if (e.clientY < r.top + r.height / 2) { index = list.cards.findIndex((c) => c.id === slot.querySelector<HTMLElement>('[data-card-id]')?.dataset.cardId); break; }
    }
    if (index < 0) index = list.cards.length;
    setDropAt((cur) => (cur && cur.listId === listId && cur.index === index ? cur : { listId, index }));
  };
  const columnDragOver = (listId: string, e: DragEvent, el: HTMLElement) => {
    const d = drag.current;
    if (!d || !board) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (d.kind === 'card') {
      const n = board.lists.find((l) => l.id === listId)!.cards.length;
      setDropAt((cur) => (cur && cur.listId === listId ? cur : { listId, index: n }));
    } else {
      const r = el.getBoundingClientRect();
      const side = e.clientX < r.left + r.width / 2 ? 'before' : 'after';
      setColDrop((cur) => (cur && cur.listId === listId && cur.side === side ? cur : { listId, side }));
    }
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    const d = drag.current;
    if (board && d?.kind === 'card' && dropAt) {
      const next = moveCard(board, d.cardId, dropAt);
      if (contentKey(next) !== contentKey(board)) commit(next);
    } else if (board && d?.kind === 'column' && colDrop) {
      const next = moveList(board, d.listId, colDrop);
      if (next !== board) commit(next);
    }
    clearDrag();
  };

  const submitNew = async () => {
    const t = newTitle.trim();
    if (!t) return;
    try {
      const f = await createBoard(t);
      setCreating(false); setNewTitle('');
      await refreshBoards();
      openBoard(f.path);
    } catch (e) { setNotice((e as Error).message); }
  };

  const title = file ? boardTitle(file.path, file.board.frontmatter) : boards?.find((b) => b.path === path)?.title ?? 'Board';
  const obsidian = path ? obsidianUrl(vault, path) : null;
  const counts = board ? { cards: board.lists.reduce((n, l) => n + l.cards.length, 0), lists: board.lists.length } : null;
  const subtitle = notice ?? (counts ? `${counts.cards} card${counts.cards === 1 ? '' : 's'} in ${counts.lists} list${counts.lists === 1 ? '' : 's'}${saving === 'saving' ? ' · Saving' : saving === 'failed' ? ' · Not saved, retrying' : ''}` : undefined);
  const boardFolder = (p: string) => p.split('/').slice(0, -1).join('/');
  // A board shows its folder; when a same-titled board shares that folder, its file path tells the two apart.
  const allBoards = boards ?? [];
  const switcherEntries: MenuEntry[] = allBoards.map((b) => {
    const where = allBoards.some((o) => o.path !== b.path && o.title === b.title && boardFolder(o.path) === boardFolder(b.path)) ? b.path.replace(/\.md$/i, '') : boardFolder(b.path);
    // A deep path wraps after a slash, never mid-word.
    const text = [`${b.cards} card${b.cards === 1 ? '' : 's'}`, where].filter(Boolean).join(' · ');
    return { value: b.path, label: b.title, secondary: text.split(/(?<=\/)/).map((part, i) => <Fragment key={i}>{i > 0 && <wbr />}{part}</Fragment>) };
  });

  const actions = vaultReady && boards && boards.length > 0 && <>
    <Menu label="Switch board" trigger={<span className="flex items-center gap-1.5"><KanbanSquare size={14} className="text-text-3" aria-hidden />Switch board</span>} entries={switcherEntries} value={path ?? undefined} onSelect={(v) => openBoard(v)} width={320} />
    {saving === 'failed' && <Button variant="ghost" onClick={retryNow}>Retry</Button>}
    {archived.length > 0 && <Button icon={Archive} onClick={() => setArchiveOpen(true)} aria-haspopup="dialog" aria-expanded={archiveOpen}>Archived cards ({archived.length})</Button>}
    <Button icon={Plus} onClick={() => setCreating(true)}>New board</Button>
    <Button icon={Settings2} onClick={() => window.dispatchEvent(new CustomEvent('canopy:open-settings', { detail: 'board' }))}>Board settings</Button>
    {obsidian && <a className="nk-btn nk-btn-default" href={obsidian} title="Open this board in Obsidian"><ExternalLink size={14} aria-hidden />Open in Obsidian</a>}
  </>;

  useEffect(() => { // after a link from the empty state or an in-app open of a new board, land on the board heading once it renders
    if (!(focusHeading.current || route.focus) || !vaultReady || boards === null || (path && !file && !fileError)) return;
    focusHeading.current = false;
    clearFocusRequest();
    const h = document.querySelector<HTMLElement>('.bd-page h1');
    if (h) { h.tabIndex = -1; h.focus(); }
  }, [vaultReady, boards, path, file, fileError, route.focus]);

  let content;
  if (!vaultReady) {
    content = <LinkVault vault={vault} onLinked={(name) => { focusHeading.current = true; setAnnounce(`Linked ${name}.`); }} />;
  } else if (boards === null || (path && !file && !fileError)) {
    content = <Skeleton />;
  } else if (listError) {
    content = <Empty title="Could not list boards" text={listError}><Button onClick={() => void refreshBoards()}>Retry</Button></Empty>;
  } else if (boards.length === 0) {
    content = <Empty icon={<KanbanSquare size={28} aria-hidden />} title="No boards yet" text={`A board is a Kanban note in ${vault.boardsFolder}. Create one to start.`}>
      <Button variant="primary" icon={Plus} onClick={async () => { try { const f = await createBoard('Canopy Board'); await refreshBoards(); openBoard(f.path); } catch (e) { setNotice((e as Error).message); } }}>Create Canopy Board</Button>
    </Empty>;
  } else if (fileError) {
    content = <Empty title="Could not open this board" text={fileError}><Button onClick={() => openBoard(boards[0].path)}>Open {boards[0].title}</Button></Empty>;
  } else if (board) {
    content = <>
      <div className="bd-filters" role="search">
        <label className="bd-search">
          <Search size={13} aria-hidden />
          <input value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} placeholder="Search cards" aria-label="Search cards" />
          {filter.q && <button type="button" className="nk-icon-btn" aria-label="Clear search" onClick={() => setFilter({ ...filter, q: '' })}><X size={13} aria-hidden /></button>}
        </label>
        {(options.machines.length > 0 || filter.machine) && <FilterMenu label="Machine" value={filter.machine} options={options.machines} onChange={(v) => setFilter({ ...filter, machine: v })} />}
        {(options.models.length > 0 || filter.model) && <FilterMenu label="Model" value={filter.model} options={options.models} onChange={(v) => setFilter({ ...filter, model: v })} />}
        {(options.folders.length > 0 || filter.folder) && <FilterMenu label="Folder" value={filter.folder} options={options.folders} onChange={(v) => setFilter({ ...filter, folder: v })} />}
        {options.tags.length > 0 && <FilterMenu label="Tag" value={filter.tag} options={options.tags} none="No tag" show={(t) => `#${t}`} onChange={(v) => setFilter({ ...filter, tag: v })} />}
        {(filter.machine || filter.model || filter.folder || filter.tag || filter.q) && <Button variant="ghost" onClick={() => setFilter({ machine: '', model: '', folder: '', tag: '', q: '' })}>Clear</Button>}
      </div>
      <ColumnScroll reduced={reduced} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) { setDropAt(null); setColDrop(null); } }}>
        {board.lists.map((l, i) => (
          <Column key={l.id} list={l} listIndex={i} listCount={board.lists.length} visible={visible} state={state} vault={vault}
            grabbedId={grab?.cardId ?? null} openId={detailId} editingId={editingId} dropAt={dropAt}
            columnDropBefore={colDrop?.listId === l.id && colDrop.side === 'before'} columnDropAfter={colDrop?.listId === l.id && colDrop.side === 'after'}
            onOpenChat={onOpenChat} onTagClick={(t) => setFilter((f) => ({ ...f, tag: t }))}
            onRename={(t) => updateList(l.id, (x) => ({ ...x, title: t }))}
            onToggleComplete={() => updateList(l.id, (x) => ({ ...x, complete: !x.complete }))}
            onDelete={() => { setColBusy((cur) => ({ ...cur, [l.id]: false })); updateList(l.id, () => null); }}
            onMoveList={(dir) => { const t = board.lists[i + dir]; if (t) commit(moveList(board, l.id, { listId: t.id, side: dir < 0 ? 'before' : 'after' })); }}
            moveTargets={board.lists.filter((x) => x.id !== l.id).map((x) => ({ id: x.id, title: x.title }))}
            onMoveCard={(id, to) => { const tl = board.lists.find((x) => x.id === to)!; commit(moveCard(board, id, { listId: to, index: tl.cards.length })); setAnnounce(`Moved to ${tl.title}.`); refocusCard(id); }}
            onAddCard={(t) => addCard(l.id, t)} addSignal={addReq?.listId === l.id ? addReq.n : 0}
            onEditStart={(id) => setEditingId(id)} onEditEnd={(id, t) => editEnd(l.id, id, t)}
            onToggleCard={(id) => toggleCard(l.id, id)} onDeleteCard={(id) => deleteCard(l.id, id)}
            onOpenCard={(id) => setDetailId(id)} onArchiveCard={(id) => archive([id], nameOf(l.cards.find((c) => c.id === id)))}
            onArchiveDone={() => archive(l.cards.filter((c) => c.checked).map((c) => c.id), `done cards from ${l.title}`)}
            onCardKeyDown={(id, e) => cardKey(l.id, id, e)}
            onCardDragStart={(id, e) => cardDragStart(l.id, id, e)} onDragEnd={clearDrag}
            onDragOverCards={dragOverCards} onDrop={drop}
            onColumnDragStart={(e) => columnDragStart(l.id, e)} onColumnDragOver={(e, el) => columnDragOver(l.id, e, el)}
            onBusy={(b) => setColBusy((cur) => (cur[l.id] === b ? cur : { ...cur, [l.id]: b }))} />
        ))}
        <button type="button" className="bd-col-new" onClick={addList}><Plus size={14} aria-hidden />Add list</button>
      </ColumnScroll>
      {detail && (
        <CardDetail key={detail.card.id} card={detail.card} listId={detail.listId} lists={board.lists.map((l) => ({ id: l.id, title: l.title }))} state={state} vault={vault}
          onText={(t) => setCardText(detail.listId, detail.card.id, t)} onToggle={() => toggleCard(detail.listId, detail.card.id)}
          onMove={(to) => { const tl = board.lists.find((x) => x.id === to)!; commit(moveCard(board, detail.card.id, { listId: to, index: tl.cards.length })); setAnnounce(`Moved to ${tl.title}.`); }}
          onArchive={() => { setDetailId(null); archive([detail.card.id], nameOf(detail.card)); }}
          onDelete={() => { setDetailId(null); deleteCard(detail.listId, detail.card.id); }}
          onOpenChat={onOpenChat} onClose={() => { setDetailId(null); refocusCard(detail.card.id, true); }} />
      )}
      {archiveOpen && (
        <ArchivePanel cards={archived} lists={board.lists.map((l) => ({ id: l.id, title: l.title }))} onClose={() => setArchiveOpen(false)}
          onRestore={(i, to) => { commit(restoreArchived(board, i, to)); setAnnounce(`Restored to ${board.lists.find((l) => l.id === to)?.title ?? 'list'}.`); if (archived.length <= 1) setArchiveOpen(false); }} />
      )}
    </>;
  }

  return (
    <div className="bd-page" data-now={now}>
      <PageHeader title={title} subtitle={subtitle} actions={actions || undefined} />
      {creating && (
        <form className="bd-newboard" onSubmit={(e) => { e.preventDefault(); void submitNew(); }}>
          <input autoFocus value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Board title" aria-label="New board title"
            onKeyDown={(e) => { if (e.key === 'Escape') { setCreating(false); setNewTitle(''); } }} />
          <Button type="submit" variant="primary" disabled={!newTitle.trim()}>Create</Button>
          <Button variant="ghost" onClick={() => { setCreating(false); setNewTitle(''); }}>Cancel</Button>
        </form>
      )}
      {content}
      {/* On body, so a dialog that makes #root inert never silences the live text or leaves a dead Undo button. */}
      {createPortal(<>
        <div className="sr-only bd-live" aria-live="polite" aria-atomic="true"><span key={said.n}>{said.text}</span></div>
        {notice ? <div className="bd-notice glass" role="status">{notice}</div>
          : undo && undo.path === path && undo.after === board && <div ref={toastEl} className="bd-notice glass">{undo.text}
            <button type="button" className="bd-notice-btn" aria-disabled={grab ? true : undefined} aria-keyshortcuts={undo.keys ? [...new Set(['Control', 'Meta'].map((m) => undo.keys.replace('Mod', m)))].join(' ') : undefined} onClick={undoLast}>Undo</button>
            {undo.keys && <kbd className="bd-notice-key">{formatKeys(undo.keys)}</kbd>}</div>}
      </>, document.body)}
    </div>
  );
}

/** Columns row with a fade and a scroll button on each clipped edge. */
function ColumnScroll({ reduced, children, onDragLeave }: { reduced: boolean; children: React.ReactNode; onDragLeave: (e: DragEvent<HTMLDivElement>) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ left: false, right: false });
  useEffect(() => {
    const n = el.current;
    if (!n) return;
    const measure = () => {
      const left = n.scrollLeft > 2;
      const right = n.scrollLeft + n.clientWidth < n.scrollWidth - 2;
      setEdge((cur) => (cur.left === left && cur.right === right ? cur : { left, right }));
    };
    measure();
    n.addEventListener('scroll', measure, { passive: true });
    const ro = new ResizeObserver(measure);
    ro.observe(n);
    for (const c of n.children) ro.observe(c);
    const mo = new MutationObserver(() => { measure(); for (const c of n.children) ro.observe(c); });
    mo.observe(n, { childList: true });
    return () => { n.removeEventListener('scroll', measure); ro.disconnect(); mo.disconnect(); };
  }, []);
  const by = (dir: -1 | 1) => el.current?.scrollBy({ left: dir * Math.max(240, el.current.clientWidth * 0.6), behavior: reduced ? 'auto' : 'smooth' });
  return (
    <div className={`bd-scroll ${edge.left ? 'at-left' : ''} ${edge.right ? 'at-right' : ''}`}>
      <div ref={el} className={`bd-columns ${reduced ? 'is-still' : ''}`} onDragLeave={onDragLeave}>{children}</div>
      {edge.left && <button type="button" className="bd-scroll-btn is-left nk-icon-btn glass" aria-label="Scroll lists left" onClick={() => by(-1)}><ChevronLeft size={16} aria-hidden /></button>}
      {edge.right && <button type="button" className="bd-scroll-btn is-right nk-icon-btn glass" aria-label="Scroll lists right" onClick={() => by(1)}><ChevronRight size={16} aria-hidden /></button>}
    </div>
  );
}

function FilterMenu({ label, value, options, onChange, none = 'Not linked', show = (o) => o }: { label: string; value: string; options: string[]; onChange: (v: string) => void; none?: string; show?: (o: string) => string }) {
  const entries: MenuEntry[] = [{ value: '', label: `All ${label.toLowerCase()}s` }, ...options.map((o) => ({ value: o, label: show(o) })), { value: NONE, label: none }];
  const shown = value === NONE ? none : value ? show(value) : label;
  return <Menu label={`Filter by ${label.toLowerCase()}`} trigger={<span className={`max-w-[160px] truncate ${value ? '' : 'text-text-2'}`}>{shown}</span>} entries={entries} value={value} onSelect={onChange} width={220} className={value ? 'is-set' : ''} />;
}

function Empty({ icon, title, text, children }: { icon?: React.ReactNode; title: string; text: string; children?: React.ReactNode }) {
  return (
    <div className="bd-empty">
      {icon && <div className="bd-empty-icon">{icon}</div>}
      <h2>{title}</h2>
      <p>{text}</p>
      {children && <div className="mt-3 flex gap-2">{children}</div>}
    </div>
  );
}

function Skeleton() {
  return (
    <div className="bd-columns bd-skeleton" aria-busy="true" aria-label="Loading board">
      {[3, 2, 4].map((n, i) => (
        <div key={i} className="bd-col">
          <div className="bd-col-head"><span className="bd-sk" style={{ width: 90 + i * 20, height: 14 }} /></div>
          <div className="bd-cards">{Array.from({ length: n }, (_, k) => <div key={k} className="bd-sk bd-sk-card" style={{ height: 44 + ((k + i) % 3) * 14 }} />)}</div>
        </div>
      ))}
    </div>
  );
}
