import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Archive, Bell, ChevronLeft, ChevronRight, Ellipsis, ExternalLink, KanbanSquare, Plus, Search, Settings2, Trash2, X } from 'lucide-react';
import type { State } from '../shared';
import { Button } from '../ui/buttons';
import { Menu, type MenuEntry } from '../ui/Menu';
import { PageHeader } from '../ui/PageHeader';
import { useReducedMotionLive } from '../ui/motion';
import { readSettings } from '../Settings';
import { formatKeys, resolveBindings } from '../shortcuts';
import { COMMAND_EVENT } from '../useShortcuts';
import { obsidianUrl, useVault } from '../vault/store';
import { BoardConflict, BoardRefused, boardTitle, createBoard, getBoardFile, leftoverSave, listBoards, newId, putBoardFile, saveBoardEdits, type BoardCard, type BoardFile, type BoardJson, type BoardList, type BoardSummary } from './api';
import { cardLabel, parseCardLinks, parseCardMeta, rowStatus, setCardDue, setCardTags } from './cardText';
import { parseFields, setField, stampBoard, type FieldKey } from './fields';
import { defaultView, isCollapsed, moveCollapsed, readCfg, renameListCfg, setCollapsed, writeCfg, type BoardCfg, type View } from './boardCfg';
import { addPlacement, applyView, colKey, dropPatch, type VCol, type VLane } from './view';
import { checkBoard } from './health';
import { AttentionPanel, HealthBar } from './AttentionPanel';
import { FieldSettings } from './FieldSettings';
import { PopMenu, Toolbar } from './Toolbar';
import { BulkBar, type BulkPatch } from './BulkBar';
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

const contentKey = (b: BoardJson) => JSON.stringify([b.archive, b.settings, b.lists.map((l) => [l.title, l.complete, l.cards.map((c) => [c.text, c.checked])])]);
/** A card's name for announcements: its shown title or link label, never raw markdown. */
const nameOf = (c?: BoardCard) => (c && cardLabel(c.text)) || 'card';
const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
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
  return { ...board, lists, settings: moveCollapsed(board.settings, board.lists, lists) };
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
  const searchEl = useRef<HTMLInputElement>(null);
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
  const [work, setWork] = useState<View | null>(null);
  const [attention, setAttention] = useState(false);
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const drag = useRef<Drag | null>(null);
  const dirty = useRef<BoardJson | null>(null);
  /** Last board content the server is known to hold, the base for merging an Obsidian change. */
  const base = useRef<BoardJson | null>(null);
  /** Path of the board whose save is running. */
  const inflight = useRef<string | null>(null);
  /** Edits made on a board while its save ran, when the page left it before the save settled. */
  const away = useRef<{ path: string; edits: BoardJson | null } | null>(null);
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

  // Another linked vault starts from its own board list, so no board of the old vault stays open.
  useEffect(() => { setBoards(null); if (vaultReady) void refreshBoards(); }, [vaultReady, vault.path, refreshBoards]);

  /** Saves edits that were still waiting when the page left their board; failures show as a notice. */
  const saveAway = useCallback((p: string, from: BoardJson, edits: BoardJson) => {
    saveBoardEdits(p, from, edits).catch((e: Error) => setNotice(`Could not save your last edits to ${p}: ${e.message}`));
  }, []);
  /** Vault the open file came from; edits only follow their board within that vault. */
  const fileVault = useRef<string | null>(null);
  const vaultRef = useRef(vault.path);
  vaultRef.current = vault.path;
  /** Edits left on a board: they wait for its running save to settle, since they were made on top of it. */
  const leave = useCallback((f: BoardFile) => {
    if (inflight.current === f.path && !away.current) away.current = { path: f.path, edits: dirty.current };
    else if (dirty.current) saveAway(f.path, base.current ?? f.board, dirty.current);
  }, [saveAway]);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const old = fileRef.current;
    if (old && old.path !== path && fileVault.current === vault.path) leave(old);
    dirty.current = null;
    window.clearTimeout(retryTimer.current); retries.current = 0; setSaving('idle');
    if (!path) { setFile(null); return; }
    let live = true;
    setFile(null); setFileError(null); setGrab(null); setEditingId(null); setDetailId(null); setArchiveOpen(false); setWork(null); setSelected(new Set()); setFieldsOpen(false);
    const ac = new AbortController();
    const from = vault.path;
    getBoardFile(path, ac.signal).then((f) => { if (live && pathRef.current === path) { base.current = f.board; fileVault.current = from; setFile(f); } }, (e: Error) => { if (live) setFileError(e.message); });
    return () => { live = false; ac.abort(); };
  }, [path, vault.path, reload, leave]);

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
    inflight.current = f.path;
    const from = fileVault.current;
    const board = dirty.current;
    const was = base.current;
    dirty.current = null;
    setSaving('saving');
    let again = true;
    /** True when the page left this board or its vault while the save ran. Edits made since then save in the background,
     * measured from what this save left on the server, and never through another vault. */
    const leftBehind = (outcome: 'saved' | 'failed' | 'refused') => {
      const left = away.current?.path === f.path ? away.current : null;
      if (!left && pathRef.current === f.path && vaultRef.current === from) return false;
      away.current = null;
      const rest = vaultRef.current === from ? leftoverSave(outcome, { base: was ?? f.board, board }, left?.edits ?? null) : null;
      if (rest) saveAway(f.path, rest.base, rest.board);
      return true;
    };
    try {
      const res = await putBoardFile(f.path, f.version, board);
      retries.current = 0;
      const cur = fileRef.current;
      if (!leftBehind('saved') && cur && cur.path === res.path) {
        base.current = board;
        const keepLocal = dirty.current || grabRef.current || drag.current || contentKey(cur.board) === contentKey(res.board);
        replaceFile({ ...cur, version: res.version, mtime: res.mtime, board: keepLocal ? cur.board : keepIds(cur.board, res.board) });
        setSaving('saved');
      }
    } catch (e) {
      // Any edits waiting after the page left now belong to the board it moved to.
      if (leftBehind(e instanceof BoardRefused ? 'refused' : 'failed')) return;
      if (e instanceof BoardRefused) {
        // The server will never take this save (file deleted or renamed, vault unlinked): say why and show the file as it was.
        dirty.current = null;
        setSaving('idle');
        setNotice(`Not saved: ${e.message}`);
        if (was) replaceFile({ ...f, board: was });
        void refreshBoards();
      } else if (e instanceof BoardConflict) {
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
      inflight.current = null;
      if (again && dirty.current) void flush();
    }
  }, [saveAway, refreshBoards, replaceFile]);
  // Leaving the page cancels the retry timer, so a save still waiting on a retry goes out now.
  useEffect(() => () => {
    window.clearTimeout(retryTimer.current);
    if (fileRef.current) leave(fileRef.current);
    dirty.current = null;
  }, [leave]);
  const retryNow = () => { retries.current = 0; void flush(); };

  /** Optimistic local update plus queued save. Prose keeps its card from `from` (default the shown board); null keeps the edit's own slots.
   * Cards that differ from `stampFrom` (default the shown board) get today's updated date. */
  const commit = useCallback((edit: BoardJson, from: BoardJson | null = fileRef.current?.board ?? null, stampFrom: BoardJson | null = fileRef.current?.board ?? null) => {
    const anchored = from ? anchorProse(from, edit) : edit;
    const next = stampBoard(stampFrom, anchored, localDate());
    setFile((cur) => (cur ? { ...cur, board: next } : cur));
    dirty.current = next;
    void flush();
    return next;
  }, [flush]);

  const busy = Boolean(fieldsOpen || editingId || grab || drag.current || dropAt || creating || Object.values(colBusy).some(Boolean));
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
          const { board: merged } = mergeBoards(base.current ?? cur.board, cur.board, res.board);
          const next = { ...res, board: keepIds(cur.board, merged) };
          base.current = next.board;
          replaceFile(next);
          const ids = new Set(next.board.lists.flatMap((l) => l.cards.map((c) => c.id)));
          setDetailId((id) => (id && !ids.has(id) ? null : id));
          setSelected((sel) => (sel.size && [...sel].some((id) => !ids.has(id)) ? new Set([...sel].filter((id) => ids.has(id))) : sel));
        }
        void refreshBoards();
      } catch { /* aborted, or next tick retries */ }
    };
    const id = window.setInterval(tick, POLL_MS);
    return () => { window.clearInterval(id); ac.abort(); };
  }, [path, file !== null, busy, refreshBoards]); // eslint-disable-line react-hooks/exhaustive-deps

  const board = file?.board ?? null;
  const today = localDate();
  const cfg = useMemo(() => readCfg(board?.settings ?? null), [board?.settings]);
  const saved = cfg.views.find((v) => v.name === cfg.view) ?? cfg.views[0] ?? defaultView();
  const view = work ?? saved;
  const commitCfg = (next: BoardCfg) => { if (board) commit({ ...board, settings: writeCfg(board.settings, next) }); };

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
  const searchOk = useMemo(() => {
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

  const lanes = useMemo<VLane[]>(() => {
    if (!board) return [];
    const all = applyView(board, cfg, view, today, (c) => searchOk.has(c.id));
    if (view.groupBy === 'status') return all;
    // A field group has an unset column; it only shows when some card has no value.
    const none = colKey(view.groupBy, '');
    const used = all.some((l) => l.cols.some((c) => c.key === none && c.cards.length));
    return used ? all : all.map((l) => ({ ...l, cols: l.cols.filter((c) => c.key !== none) }));
  }, [board, cfg, view, today, searchOk]);
  const visible = useMemo(() => new Set(lanes.flatMap((l) => l.cols.flatMap((c) => c.cards.map((x) => x.id)))), [lanes]);
  const manual = view.groupBy === 'status' && !view.swimlane && view.sort === 'manual';
  const plain = view.groupBy === 'status' && !view.swimlane;
  const uidOf = (lane: VLane, col: VCol) => (plain && col.listId ? col.listId : view.swimlane ? `${lane.key}::${col.key}` : col.key);
  const colMap = useMemo(() => {
    const m = new Map<string, { col: VCol; lane: VLane }>();
    for (const lane of lanes) for (const col of lane.cols) m.set(uidOf(lane, col), { col, lane });
    return m;
  }, [lanes]); // eslint-disable-line react-hooks/exhaustive-deps
  const collapsedCol = (col: VCol) => {
    const i = col.listId && board ? board.lists.findIndex((x) => x.id === col.listId) : -1;
    return i >= 0 ? isCollapsed(board!.settings, i) : cfg.collapsedGroups.includes(col.key);
  };
  // Card ids in on-screen order, one array per column, for arrow-key navigation and focus repair. A collapsed column shows no cards.
  const navLists = useMemo(() => lanes.flatMap((l) => l.cols.map((c) => (collapsedCol(c) ? [] : c.cards.map((x) => x.id)))), [lanes, board?.settings, cfg]); // eslint-disable-line react-hooks/exhaustive-deps
  const listOf = (cardId: string) => board?.lists.find((l) => l.cards.some((c) => c.id === cardId))?.id ?? '';
  const issues = useMemo(() => (board ? checkBoard(board, cfg, today) : []), [board, cfg, today]);
  const values = useMemo(() => {
    // A blank option is one still being named in Field settings; it is not a value to filter or set.
    const out = { owner: new Set<string>(cfg.people.map((p) => p.name).filter(Boolean)), client: new Set<string>(), type: new Set<string>(), priority: new Set<string>(), health: new Set<string>() };
    for (const k of ['client', 'type', 'priority', 'health'] as const) for (const o of cfg.options[k]) if (o.name) out[k].add(o.name);
    for (const l of board?.lists ?? []) for (const c of l.cards) {
      const f = parseFields(c.text);
      if (f.owner) out.owner.add(f.owner);
      if (f.owner2) out.owner.add(f.owner2);
      for (const k of ['client', 'type', 'priority', 'health'] as const) if (f[k]) out[k].add(f[k]!);
    }
    return { owner: [...out.owner], client: [...out.client], type: [...out.type], priority: [...out.priority], health: [...out.health] };
  }, [board, cfg]);

  // Card edits.
  const updateList = (listId: string, fn: (l: BoardList) => BoardList | null) => {
    if (!board) return;
    const lists = board.lists.flatMap((l) => { if (l.id !== listId) return [l]; const n = fn(l); return n ? [n] : []; });
    commit({ ...board, lists, settings: lists.length === board.lists.length ? board.settings : moveCollapsed(board.settings, board.lists, lists) });
  };
  const addCard = (lane: VLane, col: VCol, typed: string) => {
    const at = board && addPlacement(board, view, col, lane, typed);
    if (at) updateList(at.listId, (l) => ({ ...l, cards: [...l.cards, { id: newId(), text: at.text, checked: l.complete }] }));
  };
  const editEnd = (listId: string, cardId: string, text: string | null) => {
    setEditingId(null);
    if (text === null) return;
    if (!text) deleteCard(listId, cardId);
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
    const to = focusAfterRemove(navLists, cardId);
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
    const restored = commit(undo.before, null, undo.before); setUndo(null);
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
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || t?.closest('input,textarea,select,[contenteditable],[role="dialog"],[role="menu"]')) return;
      if (!searchEl.current) return;
      e.preventDefault();
      searchEl.current.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const onCommand = useRef<(id: string) => void>(() => {});
  onCommand.current = (id) => {
    if (!board || grab || document.querySelector('[role="menu"],[role="listbox"]')) return;
    if (id === 'board.undo') undoLast();
    // The app binds / to the chat composer; on the board it means search.
    if (id === 'session.focusComposer') searchEl.current?.focus();
    // Columns carry their on-screen id, which in grouped and swimlane views is not a board list id.
    const first = lanes[0]?.cols[0];
    if (id === 'board.addCard' && first) {
      const at = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-list-id]')?.dataset.listId;
      const listId = at && colMap.has(at) ? at : uidOf(lanes[0], first);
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
      if (!grab && !manual) { setAnnounce('Keyboard move works in the status view with manual sort. Use Move to in the card menu here.'); return; }
      if (!grab) { setGrab({ cardId, origin: board }); setAnnounce(`Picked up ${title}. Arrow keys move it, Space drops, Escape cancels.`); }
      else { setGrab(null); if (contentKey(grab.origin) !== contentKey(board)) commit(board, grab.origin, grab.origin); setAnnounce(`Dropped ${title} in ${list.title}, position ${ci + 1} of ${list.cards.length}.`); }
      return;
    }
    if (e.key === 'Enter' && !grab) { e.preventDefault(); setDetailId(cardId); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && !grab) { e.preventDefault(); deleteCard(listId, cardId); return; }
    if (!grab && NAV_KEYS.includes(e.key) && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
      e.preventDefault();
      const to = focusTarget(navLists, cardId, e.key);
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
    // A collapsed list shows no cards, so a moved card would vanish from focus; skip over it.
    const dir = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    let ni = li + dir;
    while (dir && ni >= 0 && ni < board.lists.length && isCollapsed(board.settings, ni)) ni += dir;
    if (dir && ni >= 0 && ni < board.lists.length) to = { listId: board.lists[ni].id, index: at(board.lists[ni], vi) };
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
  // Focus that moves to anything other than the grabbed card (a click elsewhere, Tab) also cancels it.
  useEffect(() => {
    if (!grab) return;
    const cancel = () => {
      setFile((cur) => (cur ? { ...cur, board: grab.origin } : cur));
      setGrab(null);
      setAnnounce('Move cancelled.');
    };
    const onKey = (e: KeyboardEvent) => {
      const a = document.activeElement as HTMLElement | null;
      if (e.key !== 'Escape' || (a && a !== document.body && a.dataset?.cardId !== grab.cardId)) return;
      e.preventDefault();
      cancel();
      refocusCard(grab.cardId);
    };
    const onFocus = (e: FocusEvent) => { if ((e.target as HTMLElement | null)?.dataset?.cardId !== grab.cardId) cancel(); };
    window.addEventListener('keydown', onKey, true);
    document.addEventListener('focusin', onFocus);
    return () => { window.removeEventListener('keydown', onKey, true); document.removeEventListener('focusin', onFocus); };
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
    if (!manual) {
      const n = colMap.get(listId)?.col.cards.length ?? 0;
      setDropAt((cur) => (cur && cur.listId === listId && cur.index === n ? cur : { listId, index: n }));
      return;
    }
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
      const n = (manual ? board.lists.find((l) => l.id === listId)?.cards.length : colMap.get(listId)?.col.cards.length) ?? 0;
      setDropAt((cur) => (cur && cur.listId === listId ? cur : { listId, index: n }));
    } else {
      const r = el.getBoundingClientRect();
      const side = e.clientX < r.left + r.width / 2 ? 'before' : 'after';
      setColDrop((cur) => (cur && cur.listId === listId && cur.side === side ? cur : { listId, side }));
    }
  };
  /** A drop in a grouped or sorted view: move to the column's list if it has one and set each field the column stands for. */
  const dropCard = (b: BoardJson, cardId: string, uid: string): BoardJson => {
    const t = colMap.get(uid);
    if (!t) return b;
    const patch = dropPatch(view, t.col, t.lane);
    let next = b;
    const to = patch.listId ? b.lists.find((l) => l.id === patch.listId) : undefined;
    if (to && listOf(cardId) !== to.id) next = moveCard(next, cardId, { listId: to.id, index: to.cards.length });
    const keys = Object.keys(patch.set) as FieldKey[];
    if (!keys.length) return next;
    return { ...next, lists: next.lists.map((l) => ({ ...l, cards: l.cards.map((c) => (c.id === cardId ? { ...c, text: keys.reduce((tx, k) => setField(tx, k, patch.set[k] ?? null), c.text) } : c)) })) };
  };
  const bulkApply = (patch: BulkPatch) => {
    if (!board || !selected.size) return;
    const ids = selected;
    const keys = Object.keys(patch.fields) as FieldKey[];
    const edit = (c: BoardCard) => {
      let text = keys.reduce((tx, k) => setField(tx, k, patch.fields[k] ?? null), c.text);
      if (patch.due !== undefined) text = setCardDue(text, patch.due);
      if (patch.tag) { const tags = parseCardMeta(text, '').tags; if (!tags.includes(patch.tag)) text = setCardTags(text, [...tags, patch.tag]); }
      return text === c.text ? c : { ...c, text };
    };
    let lists = board.lists.map((l) => ({ ...l, cards: l.cards.map((c) => (ids.has(c.id) ? edit(c) : c)) }));
    if (patch.listId) {
      const moved = lists.flatMap((l) => l.cards.filter((c) => ids.has(c.id) && l.id !== patch.listId));
      lists = lists.map((l) => (l.id === patch.listId ? { ...l, cards: [...l.cards, ...moved.map((c) => ({ ...c, checked: l.complete }))] } : { ...l, cards: l.cards.filter((c) => !moved.includes(c)) }));
    }
    commit({ ...board, lists });
    setAnnounce(`Updated ${ids.size} card${ids.size === 1 ? '' : 's'}.`);
  };
  const toggleSelect = (id: string) => setSelected((cur) => { const n = new Set(cur); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  useEffect(() => {
    if (!selected.size) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('[role="menu"],[role="listbox"],[role="dialog"]')) return;
      setSelected(new Set());
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [selected.size]);
  const drop = (e: DragEvent) => {
    e.preventDefault();
    const d = drag.current;
    if (board && d?.kind === 'card' && dropAt) {
      const next = manual ? moveCard(board, d.cardId, dropAt) : dropCard(board, d.cardId, dropAt.listId);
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

  const deleteBoard = async () => {
    if (!path || !window.confirm(`Delete the board ${boards?.find((b) => b.path === path)?.title ?? path}? Its file is removed from the vault and cannot be undone here.`)) return;
    try {
      const r = await fetch(`/api/boards/file?path=${encodeURIComponent(path)}`, { method: 'DELETE' });
      if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Could not delete the board.');
      const rest = (boards ?? []).filter((b) => b.path !== path);
      await refreshBoards();
      openBoard(rest[0]?.path ?? null);
    } catch (e) { setNotice((e as Error).message); }
  };

  const title = file ? boardTitle(file.path, file.board.frontmatter) : boards?.find((b) => b.path === path)?.title ?? 'Board';
  const obsidian = path ? obsidianUrl(vault, path) : null;
  const counts = board ? { cards: board.lists.reduce((n, l) => n + l.cards.length, 0), lists: board.lists.length } : null;
  const working = useMemo(() => {
    const keys = new Set<string>();
    for (const k of cardLinks.values()) for (const x of k) if (rowStatus(state.sessions[x]) === 'working') keys.add(x);
    return keys.size;
  }, [cardLinks, state]);
  const subtitle = notice ?? (counts ? `${title}, ${counts.cards} card${counts.cards === 1 ? '' : 's'}, ${working} chat${working === 1 ? '' : 's'} working${saving === 'saving' ? ' · Saving' : saving === 'failed' ? ' · Not saved, retrying' : ''}` : undefined);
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
    {board && <Button icon={Bell} className={`tb-ctl ${attention ? 'tb-set' : ''}`} aria-pressed={attention} onClick={() => setAttention((a) => !a)}>
      Attention{issues.length > 0 && <><span className="tb-attn-dot" aria-hidden /><span className="tb-n">{issues.length}</span></>}
    </Button>}
    {saving === 'failed' && <Button variant="ghost" className="tb-ctl" onClick={retryNow}>Retry</Button>}
    <PopMenu label="Board menu" compact align="right" icon={<Ellipsis size={14} aria-hidden />} sections={[{ rows: [
      { kind: 'action', label: 'New board', icon: <Plus size={14} aria-hidden />, onPick: () => setCreating(true) },
      ...(obsidian ? [{ kind: 'action' as const, label: 'Open in Obsidian', icon: <ExternalLink size={14} aria-hidden />, href: obsidian }] : []),
      { kind: 'action', label: 'Board settings', icon: <Settings2 size={14} aria-hidden />, onPick: () => window.dispatchEvent(new CustomEvent('canopy:open-settings', { detail: 'board' })) },
      ...(archived.length > 0 ? [{ kind: 'action' as const, label: `Archived cards (${archived.length})`, icon: <Archive size={14} aria-hidden />, onPick: () => setArchiveOpen(true) }] : []),
    ] }, ...(path ? [{ rows: [
      { kind: 'action' as const, label: 'Delete board', icon: <Trash2 size={14} aria-hidden />, onPick: () => void deleteBoard() },
    ] }] : [])]} />
  </>;
  const picker = vaultReady && boards && boards.length > 0 && (
    <Menu label="Switch board" className="tb-menu" trigger={<span className="flex items-center gap-1.5"><KanbanSquare size={14} aria-hidden />{title}</span>} entries={switcherEntries} value={path ?? undefined} onSelect={(v) => openBoard(v)} width={320} />
  );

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
    content = <Empty title="Could not open this board" text={fileError}><Button onClick={() => setReload((n) => n + 1)}>Try again</Button>{picker}</Empty>;
  } else if (board) {
    const renderCol = (lane: VLane, col: VCol) => {
      const uid = uidOf(lane, col);
      const real = col.listId ? board.lists.find((x) => x.id === col.listId) : undefined;
      const idx = real ? board.lists.indexOf(real) : -1;
      const virtual = !(plain && real);
      const realId = real?.id ?? uid;
      const list: BoardList = manual && real ? real : { id: uid, title: col.title, complete: real?.complete ?? false, cards: col.cards };
      const collapsed = collapsedCol(col);
      return (
        <Column key={uid} list={list} listIndex={idx} listCount={board.lists.length} visible={visible} state={state} vault={vault}
          cfg={cfg} shown={view.shown} today={today} selectedIds={selected} onSelectToggle={toggleSelect}
          points={col.points} wipLimit={real ? cfg.wip[real.title] ?? null : null} color={col.color} virtual={virtual}
          collapsed={collapsed}
          onCollapse={(v) => {
            if (real) commit({ ...board, settings: setCollapsed(board.settings, board.lists.length, idx, v) });
            else commitCfg({ ...cfg, collapsedGroups: v ? [...cfg.collapsedGroups, col.key] : cfg.collapsedGroups.filter((k) => k !== col.key) });
          }}
          grabbedId={grab?.cardId ?? null} openId={detailId} editingId={editingId} dropAt={dropAt}
          columnDropBefore={colDrop?.listId === realId && colDrop.side === 'before'} columnDropAfter={colDrop?.listId === realId && colDrop.side === 'after'}
          onOpenChat={onOpenChat} onTagClick={(t) => setFilter((f) => ({ ...f, tag: t }))}
          onRename={(t) => {
            if (!real) return;
            const lists = board.lists.map((x) => (x.id === real.id ? { ...x, title: t } : x));
            // Another list still titled the old name keeps its settings.
            const shared = board.lists.some((x) => x.id !== real.id && x.title === real.title);
            commit({ ...board, lists, settings: shared ? board.settings : writeCfg(board.settings, renameListCfg(cfg, real.title, t)) });
          }}
          onToggleComplete={() => updateList(realId, (x) => ({ ...x, complete: !x.complete }))}
          onDelete={() => { setColBusy((cur) => ({ ...cur, [uid]: false })); updateList(realId, () => null); }}
          onMoveList={(dir) => { const t = board.lists[idx + dir]; if (t && real) commit(moveList(board, real.id, { listId: t.id, side: dir < 0 ? 'before' : 'after' })); }}
          moveTargets={board.lists.filter((x) => x.id !== real?.id).map((x) => ({ id: x.id, title: x.title }))}
          onMoveCard={(id, to) => { const tl = board.lists.find((x) => x.id === to)!; commit(moveCard(board, id, { listId: to, index: tl.cards.length })); setAnnounce(`Moved to ${tl.title}.`); refocusCard(id); }}
          onAddCard={(t) => addCard(lane, col, t)} addSignal={addReq?.listId === uid ? addReq.n : 0}
          onEditStart={(id) => setEditingId(id)} onEditEnd={(id, t) => editEnd(listOf(id), id, t)}
          onToggleCard={(id) => toggleCard(listOf(id), id)} onDeleteCard={(id) => deleteCard(listOf(id), id)}
          onOpenCard={(id) => setDetailId(id)} onArchiveCard={(id) => archive([id], nameOf(col.cards.find((c) => c.id === id)))}
          onArchiveDone={() => archive(col.cards.filter((c) => c.checked).map((c) => c.id), `done cards from ${col.title}`)}
          onCardKeyDown={(id, e) => cardKey(listOf(id), id, e)}
          onCardDragStart={(id, e) => cardDragStart(listOf(id), id, e)} onDragEnd={clearDrag}
          onDragOverCards={dragOverCards} onDrop={drop}
          onColumnDragStart={(e) => columnDragStart(realId, e)} onColumnDragOver={(e, el) => columnDragOver(drag.current?.kind === 'card' ? uid : realId, e, el)}
          onBusy={(b) => setColBusy((cur) => (cur[uid] === b ? cur : { ...cur, [uid]: b }))} />
      );
    };
    const leave = (e: DragEvent<HTMLDivElement>) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) { setDropAt(null); setColDrop(null); } };
    content = <>
      <Toolbar picker={picker} cfg={cfg} view={view} modified={work !== null} values={values}
        onView={(patch) => setWork({ ...view, ...patch })}
        onSwitch={(name) => { setWork(null); if (name !== cfg.view) commitCfg({ ...cfg, view: name }); }}
        onSave={(name) => { const v = { ...view, name }; commitCfg({ ...cfg, views: cfg.views.some((x) => x.name === name) ? cfg.views.map((x) => (x.name === name ? v : x)) : [...cfg.views, v], view: name }); setWork(null); setAnnounce(`Saved view ${name}.`); }}
        onFields={() => setFieldsOpen(true)}
        search={
        <label className="bd-search">
          <Search size={13} aria-hidden />
          <input ref={searchEl} value={filter.q} onChange={(e) => setFilter({ ...filter, q: e.target.value })} placeholder="Search cards" aria-label="Search cards" aria-keyshortcuts="/" />
          {!filter.q && <kbd className="bd-search-key" aria-hidden>/</kbd>}
          {filter.q && <button type="button" className="nk-icon-btn" aria-label="Clear search" onClick={() => setFilter({ ...filter, q: '' })}><X size={13} aria-hidden /></button>}
        </label>
        }>
        {(options.machines.length > 0 || filter.machine) && <FilterMenu label="Machine" value={filter.machine} options={options.machines} onChange={(v) => setFilter({ ...filter, machine: v })} />}
        {(options.models.length > 0 || filter.model) && <FilterMenu label="Model" value={filter.model} options={options.models} onChange={(v) => setFilter({ ...filter, model: v })} />}
        {(options.folders.length > 0 || filter.folder) && <FilterMenu label="Folder" value={filter.folder} options={options.folders} onChange={(v) => setFilter({ ...filter, folder: v })} />}
        {options.tags.length > 0 && <FilterMenu label="Tag" value={filter.tag} options={options.tags} none="No tag" show={(t) => `#${t}`} onChange={(v) => setFilter({ ...filter, tag: v })} />}
        {(filter.machine || filter.model || filter.folder || filter.tag || filter.q) && <Button variant="ghost" onClick={() => setFilter({ machine: '', model: '', folder: '', tag: '', q: '' })}>Clear</Button>}
      </Toolbar>
      <div className="bd-body">
        <div className="bd-body-main">
          {view.swimlane ? (
            <div className="bd-lanes" onDragLeave={leave}>
              {lanes.map((lane) => (
                <section key={lane.key} className="bd-lane" aria-label={lane.title}>
                  <h2 className="bd-lane-head">{lane.title}<span className="bd-col-count">{lane.cols.reduce((n, c) => n + c.cards.length, 0)}</span></h2>
                  <div className="bd-lane-row">{lane.cols.map((c) => renderCol(lane, c))}</div>
                </section>
              ))}
            </div>
          ) : (
            <ColumnScroll reduced={reduced} onDragLeave={leave}>
              {(lanes[0]?.cols ?? []).map((c) => renderCol(lanes[0], c))}
              {plain && <button type="button" className="bd-col-new" onClick={addList}><Plus size={14} aria-hidden />Add list</button>}
            </ColumnScroll>
          )}
        </div>
        {attention && <AttentionPanel board={board} cfg={cfg} today={today} onClose={() => setAttention(false)} onOpenCard={(id) => setDetailId(id)} />}
      </div>
      {selected.size > 0 && <BulkBar count={selected.size} cfg={cfg} values={values} tags={options.tags} onArchive={() => { const ids = [...selected]; setSelected(new Set()); archive(ids, `${ids.length} card${ids.length === 1 ? '' : 's'}`); }} lists={board.lists.map((l) => ({ id: l.id, title: l.title }))} onApply={bulkApply} onClear={() => setSelected(new Set())} />}
      {fieldsOpen && <FieldSettings cfg={cfg} lists={board.lists.map((l) => ({ id: l.id, title: l.title }))} onChange={commitCfg} onClose={() => setFieldsOpen(false)} />}
      {detail && (
        <CardDetail key={detail.card.id} cfg={cfg} today={today} card={detail.card} listId={detail.listId} lists={board.lists.map((l) => ({ id: l.id, title: l.title }))} state={state} vault={vault}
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
    <div className={`bd-page ${selected.size ? 'has-bulk' : ''}`} data-now={now}>
      <div className="dg-field-pin bd-field" aria-hidden><div className="dg-field" /></div>
      <PageHeader title={title} subtitle={subtitle && <>{subtitle}{board && !notice && <> · <HealthBar board={board} cfg={cfg} today={today} /></>}</>} actions={actions || undefined} />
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
  return (
    <span className={`tb-chip ${value ? 'is-on' : ''}`}>
      <Menu label={`Filter by ${label.toLowerCase()}`} trigger={<span className="max-w-[160px] truncate">{shown}</span>} entries={entries} value={value} onSelect={onChange} width={220} className="tb-menu" />
      {value && <button type="button" className="tb-chip-x" aria-label={`Clear ${label.toLowerCase()} filter`} onClick={() => onChange('')}><X size={14} aria-hidden /></button>}
    </span>
  );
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
