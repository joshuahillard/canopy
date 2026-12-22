import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, FileText, Info, KanbanSquare, MessageSquare, Search, TextSearch, Zap } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { leafIn } from './ui/motion';
import { GlassOverlay } from './ui/GlassOverlay';
import { Button } from './ui';
import type { Session } from './shared';
import { sessionTitle } from './sessions';
import { composing, formatKeys } from './shortcuts';
import { statusColor, type Status } from './StatusBadge';
import { useVaultSearch, type VaultHit } from './vault/palette'; // board lane
import { matchSnippet, requestJump, searchTranscripts, type SearchChat, type SearchHit } from './qol/search';
import { shortAge } from './canopy/live';
import { qolCommands } from './qol/commands';
import { useSkills } from './qol/skills';
import { useAccounts } from './customers/accounts';
import { openCustomers } from './customers/route';

interface Row { cmd?: PaletteCommand; item?: Item; note?: VaultHit; hit?: { chat: SearchChat; hit: SearchHit } }

const rowKey = (r: Row) => (r.cmd ? `cmd/${r.cmd.id}` : r.hit ? `hit/${r.hit.chat.key}/${r.hit.hit.ts}` : r.note ? `note/${r.note.group ?? ''}/${r.note.path}/${r.note.title}` : `${r.item!.sessionKey}/${r.item!.subagentId ?? ''}`);
/** The selectable row at or after i, else the last one before it: status rows are never selected. */
export function optionIndex(rows: Row[], i: number): number {
  const at = Math.max(0, Math.min(i, rows.length - 1));
  for (let j = at; j < rows.length; j++) if (!rows[j].cmd?.status) return j;
  for (let j = at - 1; j >= 0; j--) if (!rows[j].cmd?.status) return j;
  return 0;
}
const groupOf = (r: Row) => (r.cmd ? (r.cmd.status ? 'Status' : (r.cmd.group ?? 'Actions')) : r.hit ? 'In messages' : r.note ? (r.note.group ?? 'Notes') : 'Chats');

function ItemSub({ it, terms }: { it: Item; terms: string[] }) {
  const m = matchSnippet(it.title, it.body, terms);
  if (!m) return <div className="truncate text-[length:var(--fs-meta)] text-text-2">{it.sub}</div>;
  return <div className="line-clamp-2 break-words text-[length:var(--fs-meta)] leading-[1.45] text-text-2">{m.text.slice(0, m.match[0])}<mark className="aw-search-mark">{m.text.slice(...m.match)}</mark>{m.text.slice(m.match[1])}</div>;
}

function Snippet({ hit }: { hit: SearchHit }) {
  const [a, b] = hit.match;
  return <>{hit.snippet.slice(0, a)}<mark className="aw-search-mark">{hit.snippet.slice(a, b)}</mark>{hit.snippet.slice(b)}</>;
}

interface Item {
  sessionKey: string;
  subagentId?: string;
  title: string;
  sub: string;
  /** Longer text the row matches on but does not show: the chat's first prompt or the agent's task. */
  body: string;
  hay: string;
  status?: Status;
}

/** Rows for each chat and its agents; a renamed or generated title shows and matches, and so does the first prompt's title. */
export function buildItems(sessions: Record<string, Session>, titles: Record<string, string> = {}): Item[] {
  const list = Object.values(sessions ?? {});
  const sorted = [...list].sort((a, b) => Date.parse(b.last_seen) - Date.parse(a.last_seen));
  const items: Item[] = [];
  for (const s of sorted) {
    const folder = s.cwd?.split(/[\\/]/).filter(Boolean).pop() ?? s.project ?? 'unknown';
    const title = titles[s.key] ?? sessionTitle(s);
    items.push({
      sessionKey: s.key,
      title,
      sub: `${folder}  ${s.host}`,
      body: s.ask ?? '',
      hay: [title, sessionTitle(s), folder, s.project, s.host, s.ask, s.model, s.cwd].filter(Boolean).join(' ').toLowerCase(),
      status: s.status as Status,
    });
    for (const a of Object.values(s.subagents ?? {})) {
      const reason = a.reason ?? a.description ?? a.agent_type ?? a.agent_id;
      items.push({
        sessionKey: s.key,
        subagentId: a.agent_id,
        title: reason,
        sub: `${a.agent_type ?? 'Agent'} in ${title}`,
        body: a.description ?? '',
        hay: [folder, s.host, a.reason, a.description, a.agent_type].filter(Boolean).join(' ').toLowerCase(),
      });
    }
  }
  return items;
}

export interface PaletteCommand { id: string; label: string; keys?: string; run: () => void; status?: boolean; /** Heading the row sits under; Actions when absent. */ group?: string; /** Quiet text after the label. */ note?: string }

export function Palette({
  open,
  sessions,
  onPick,
  onClose,
  commands,
  deleted,
  titles,
}: {
  open: boolean;
  sessions: Record<string, Session>;
  /** Renamed and generated chat titles by chat key (useTitles). */
  titles?: Record<string, string>;
  onPick: (sessionKey: string, subagentId?: string) => void;
  onClose: () => void;
  commands: PaletteCommand[];
  /** Chats deleted in the sidebar; their saved messages stay on the server but never show as hits. */
  deleted: ReadonlySet<string>;
}) {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const reduce = useReducedMotion();
  /** True while the palette lists models instead of everything. */
  const [models, setModels] = useState(false);
  const { accounts } = useAccounts();
  const skills = useSkills(open);

  // Clear on close, not on open: letters typed right after Ctrl+K would otherwise join the last query before it clears.
  useEffect(() => {
    if (open) input.current?.focus();
    else { setQ(''); setIdx(0); setModels(false); }
  }, [open]);

  const all = useMemo(() => buildItems(sessions, titles), [sessions, titles]);
  const notes = useVaultSearch(q, open && !models);
  const shown = useMemo<Row[]>(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    const every = (text: string) => terms.every((t) => text.toLowerCase().includes(t));
    const list = [...commands, ...qolCommands()] as PaletteCommand[];
    const modelCmds = list.filter((c) => c.id.startsWith('model-') && c.id !== 'model-current');
    // The model rows from the shell collapse into one row that opens them as a sub-list.
    if (models) return modelCmds.filter((c) => every(c.label)).map((c) => ({ cmd: { ...c, group: 'Default model' } }));
    const more: PaletteCommand[] = modelCmds.length ? [{ id: 'model-more', label: 'Set default model...', run: () => {} }] : [];
    const cmds: Row[] = [...list.filter((c) => !modelCmds.includes(c)), ...more]
      .filter((c) => every(c.label))
      .sort((a, b) => Number(!!a.status) - Number(!!b.status))
      .map((c) => ({ cmd: c }));
    const accountRows: Row[] = !terms.length ? [] : accounts.filter((a) => every(a.key)).slice(0, 6)
      .map((a) => ({ cmd: { id: `account-${a.folder}`, label: a.key, note: `${a.open} open · ${a.blocked} blocked`, group: 'Accounts', run: () => openCustomers(a.folder) } }));
    const skillRows: Row[] = !terms.length ? [] : skills.filter((k) => every(`${k.name} ${k.description}`)).slice(0, 6)
      .map((k) => ({ cmd: { id: `skill-${k.name}`, label: `/${k.name}`, note: k.description, group: 'Skills', run: () => window.dispatchEvent(new CustomEvent('canopy:new-chat', { detail: { prompt: `/${k.name} ` } })) } }));
    const chats: Row[] = all
      .filter((it) => terms.every((t) => it.hay.includes(t) || it.title.toLowerCase().includes(t)))
      .map((item) => ({ item }));
    return [...cmds, ...accountRows, ...skillRows, ...chats];
  }, [all, commands, q, models, accounts, skills]);
  const noteRows = useMemo<Row[]>(() => notes.slice(0, 8).map((note) => ({ note })), [notes]); // board lane: vault rows always fit under the 50-row cap

  const [found, setFound] = useState<{ q: string; chats: SearchChat[]; total: number; failed?: boolean } | null>(null);
  const [searching, setSearching] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const query = q.trim();
    if (!open || models || query.length < 3) { setFound(null); setSearching(false); return; }
    const controller = new AbortController();
    setSearching(true);
    const timer = setTimeout(() => {
      searchTranscripts(query, controller.signal)
        .then((r) => setFound({ q: query, chats: r.chats, total: r.total }))
        .catch(() => { if (!controller.signal.aborted) setFound({ q: query, chats: [], total: 0, failed: true }); })
        .finally(() => { if (!controller.signal.aborted) setSearching(false); });
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [q, open, attempt, models]);
  const searchFailed = !!found?.failed && found.q === q.trim() && !searching;
  const rows = useMemo<Row[]>(() => {
    if (models) return shown;
    if (!found || found.q !== q.trim()) return [...shown.slice(0, 50 - noteRows.length), ...noteRows];
    // Two copies of one reply can share a preview; show each preview once per chat.
    // When the words name a command, the command is the answer; keep message hits to a few below it.
    const commandHit = shown.some((r) => r.cmd);
    const hits: Row[] = found.chats.filter((c) => !deleted.has(c.key)).flatMap((chat) => chat.hits.filter((h, i, all) => all.findIndex((x) => x.snippet === h.snippet) === i).slice(0, 2).map((hit) => ({ hit: { chat, hit } }))).slice(0, commandHit ? 4 : 14);
    return [...shown.slice(0, 50 - hits.length - noteRows.length), ...hits, ...noteRows];
  }, [found, shown, noteRows, q, deleted, models]);

  // When late results (message hits, vault rows) arrive for the same query, the highlight stays on its row.
  const picked = useRef<string | null>(null);
  useEffect(() => { picked.current = null; setIdx(0); }, [q]);
  useEffect(() => {
    const i = picked.current ? rows.findIndex((r) => rowKey(r) === picked.current) : -1;
    setIdx((cur) => (i >= 0 ? i : optionIndex(rows, cur)));
  }, [rows]);
  useEffect(() => { picked.current = rows[idx] ? rowKey(rows[idx]) : null; }, [idx]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    document.getElementById(`palette-opt-${idx}`)?.scrollIntoView({ block: 'nearest' });
  }, [idx, rows.length]);

  const pick = (r: Row) => {
    if (r.cmd?.status) return;
    if (r.cmd?.id === 'model-more') {
      setModels(true); setQ(''); setIdx(0);
    } else if (r.cmd) {
      onClose();
      r.cmd.run();
    } else if (r.note) {
      onClose();
      if (r.note.run) r.note.run(); else window.location.href = r.note.href;
    } else if (r.item) {
      onPick(r.item.sessionKey, r.item.subagentId);
      onClose();
    } else if (r.hit) {
      requestJump({ sessionKey: r.hit.chat.key, ts: r.hit.hit.ts, q: found?.q ?? q, agentId: r.hit.hit.agent_id });
      onPick(r.hit.chat.key);
      onClose();
    }
  };

  const onKey = (ev: React.KeyboardEvent) => {
    if (composing(ev.nativeEvent)) return;
    // Status rows are not options, so arrows step over them.
    const step = (dir: 1 | -1) => setIdx((i) => {
      for (let j = i + dir; j >= 0 && j < rows.length; j += dir) if (!rows[j].cmd?.status) return j;
      return i;
    });
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      step(1);
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      step(-1);
    } else if (ev.key === 'Enter' && !composing(ev.nativeEvent)) {
      ev.preventDefault();
      const it = rows[idx];
      if (it && !it.cmd?.status) pick(it);
    }
  };

  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  return (
    <GlassOverlay open={open} onClose={onClose} label="Command palette" className="aw-palette">
      <div className="flex items-center gap-2.5 border-b border-border px-4 py-3.5">
        <Search size={16} className="shrink-0 text-text-3" aria-hidden />
        <input
          ref={input}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onKey}
          placeholder={models ? 'Choose the default model' : 'Search chats, messages, notes, accounts, skills and commands'}
          role="combobox"
          aria-label="Command palette"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-autocomplete="list"
          aria-activedescendant={rows[idx] ? `palette-opt-${idx}` : undefined}
          spellCheck={false}
          className="w-full bg-transparent text-[length:var(--fs-title)] text-text outline-none focus-visible:underline focus-visible:decoration-[var(--focus-ring)] focus-visible:underline-offset-4 placeholder:text-text-3"
        />
      </div>
      <ul ref={listRef} id="palette-list" role="listbox" aria-label="Results" className="max-h-[var(--pal-list-max)] scroll-pb-2 overflow-y-auto p-1 pb-2">
        {rows.length === 0 && <li role="presentation" className="px-3 py-2 text-[length:var(--fs-body)] text-text-2">{searching ? 'Searching messages…' : searchFailed ? 'Message search failed.' : 'Nothing matches this search.'}</li>}
        {rows.map((r, i) => {
          const it = r.item;
          const key = r.cmd ? `cmd/${r.cmd.id}` : r.hit ? `hit/${r.hit.chat.key}/${r.hit.hit.ts}/${i}` : r.note ? `note/${r.note.path}/${i}` : `${it!.sessionKey}/${it!.subagentId ?? ''}`;
          const group = groupOf(r);
          const heading = i === 0 || groupOf(rows[i - 1]) !== group;
          const statusRow = !!r.cmd?.status;
          return (
            <Fragment key={key}>
              {heading && <li role="presentation" className="flex items-baseline px-3 pb-1 pt-2 text-[length:var(--fs-meta)] font-medium uppercase tracking-wide text-text-2">{group}
                {r.hit && found && <span className="ml-auto normal-case tracking-normal">{found.total} {found.total === 1 ? 'match' : 'matches'}</span>}</li>}
              <motion.li
                id={`palette-opt-${i}`}
                role={statusRow ? 'presentation' : 'option'}
                aria-selected={statusRow ? undefined : i === idx}
                variants={reduce ? { hidden: { opacity: 0 }, shown: { opacity: 1 } } : leafIn}
                initial="hidden"
                animate="shown"
                onMouseMove={() => { if (!statusRow) setIdx(i); }}
                {...(!statusRow ? { onClick: () => pick(r) } : {})}
                className={`min-h-[34px] rounded-[var(--radius-s)] px-3 py-1.5 ${statusRow ? 'text-text-2 cursor-default' : `cursor-pointer ${i === idx ? 'bg-hover' : ''}`}`}
              >
                {r.hit ? (
                  <div className="flex items-start gap-2.5">
                    <TextSearch size={14} className="mt-[3px] shrink-0 text-text-3" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[length:var(--fs-body)] text-text-2">
                        <span className="min-w-0 line-clamp-2 break-words text-text">{r.hit.chat.title}</span>
                        <span className="ml-auto shrink-0 text-[length:var(--fs-meta)] tabular-nums text-text-2">{r.hit.hit.kind === 'you' ? 'You' : r.hit.hit.kind === 'agent' ? (r.hit.hit.agent_type ?? 'Agent') : 'Reply'} · {shortAge(Math.max(0, Date.now() - Date.parse(r.hit.hit.ts)))} ago</span>
                      </div>
                      <div className="line-clamp-2 break-words text-[length:var(--fs-meta)] leading-[1.45] text-text-2"><Snippet hit={r.hit.hit} /></div>
                    </div>
                  </div>
                ) : r.cmd ? (
                  <div className="flex items-center gap-2.5 text-[length:var(--fs-title)] text-text">
                    {statusRow ? <Info size={14} className="shrink-0 text-text-3" aria-hidden /> : <Zap size={14} className="shrink-0 text-text-3" aria-hidden />}
                    <span className="min-w-0 truncate">{r.cmd.label}</span>
                    <span className="min-w-0 flex-1 truncate text-[length:var(--fs-meta)] text-text-2">{r.cmd.note}</span>
                    {r.cmd.keys && !statusRow && <kbd className="nk-kbd ml-auto shrink-0">{formatKeys(r.cmd.keys)}</kbd>}
                  </div>
                ) : r.note ? (
                  <div className="flex items-center gap-2.5">
                    {r.note.group === 'Cards' || r.note.kanban ? <KanbanSquare size={14} className="shrink-0 text-text-3" aria-hidden /> : <FileText size={14} className="shrink-0 text-text-3" aria-hidden />}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[length:var(--fs-title)] text-text" title={r.note.path}>{r.note.title}</div>
                      <div className="truncate text-[length:var(--fs-meta)] text-text-2">{r.note.snippet || r.note.path}</div>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2.5">
                    {it!.subagentId ? <Bot size={14} className="shrink-0 text-text-3" aria-hidden /> : <MessageSquare size={14} className="shrink-0 text-text-3" aria-hidden />}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start gap-2 text-[length:var(--fs-title)] text-text">
                        {it!.status && (
                          <>
                            <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: statusColor(it!.status) }} aria-hidden />
                            <span className="sr-only">{it!.status}:</span>
                          </>
                        )}
                        <span className="min-w-0 line-clamp-2 break-words">{it!.title}</span>
                      </div>
                      <ItemSub it={it!} terms={terms} />
                    </div>
                  </div>
                )}
              </motion.li>
            </Fragment>
          );
        })}
      </ul>
      <div className="flex items-center gap-3 border-t border-border px-4 py-2 text-[length:var(--fs-meta)] text-text-2">
        <span><kbd className="nk-kbd">Enter</kbd> open</span>
        {searching && <span role="status" className="ml-auto">Searching messages…</span>}
        {searchFailed && <span role="alert" className="ml-auto flex items-center gap-2 text-stale">Message search failed.<Button onClick={() => { setAttempt((n) => n + 1); input.current?.focus(); }}>Retry</Button></span>}
        <span><kbd className="nk-kbd">Esc</kbd> close</span>
      </div>
    </GlassOverlay>
  );
}
