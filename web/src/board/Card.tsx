import { useEscape } from './useEscape';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { AlarmClock, Archive, ArrowRightLeft, Ban, Bot, CalendarDays, CalendarX2, Check, FileText, GitBranch, MoreHorizontal, Trash2 } from 'lucide-react';
import type { State } from '../shared';
import { cleanTitle } from '../sessions';
import { statusColor, type Status } from '../StatusBadge';
import { modelInfo } from '../models';
import { obsidianUrl, type VaultConfig } from '../vault/store';
import type { BoardCard } from './api';
import { ActionMenu } from './ActionMenu';
import { Avatar, FieldChip } from './Chips';
import { parseFields, stripFields } from './fields';
import { optColor, type BoardCfg, type ShownKey } from './boardCfg';
import { badDueDate, cardFoot, cardLabel, chatRows, dueDateLabel, parseCardLinks, parseCardMeta, stripCardMeta, tagHue, type ChatRow, type DueState } from './cardText';

export interface CardProps {
  card: BoardCard;
  state: State;
  vault: VaultConfig;
  listTitle: string;
  position: string;
  grabbed: boolean;
  open: boolean;
  editing: boolean;
  onOpenChat: (key: string) => void;
  onEditStart: () => void;
  onOpen: () => void;
  onArchive: () => void;
  onEditEnd: (text: string | null) => void;
  onToggle: () => void;
  onDelete: () => void;
  moves: { title: string; onMove: () => void }[];
  onKeyDown: (e: ReactKeyboardEvent<HTMLDivElement>) => void;
  onDragStart: (e: React.DragEvent) => void;
  onDragEnd: () => void;
  onTagClick?: (tag: string) => void;
  cfg: BoardCfg;
  shown: ShownKey[];
  today: string;
  selected: boolean;
  onSelectToggle: () => void;
}

/** Chips shown before the rest collapse into +n. */
const FIELD_CAP = 2;
const CHIP_CAP = 3;

const dueText = (date: string, s: DueState) => (s === 'today' ? 'Today' : date);

export const modelLabel = (id: string | null | undefined) => (id ? modelInfo(id)?.label ?? id.replace(/\[.*\]$/, '') : null);

function ChatRowButton({ row, onOpen }: { row: ChatRow; onOpen: () => void }) {
  const title = row.label || cleanTitle(row.ask) || 'Chat';
  const tip = `${title}${row.modelName ? ` · ${row.modelName}` : ''} · ${row.status}`;
  return (
    <button type="button" className="bd-chatrow" title={tip} aria-label={`Open chat ${title}, ${row.status}`} onClick={(e) => { e.stopPropagation(); onOpen(); }} onKeyDown={(e) => e.stopPropagation()} draggable={false}>
      <span className="bd-chatrow-dot" style={{ background: statusColor(row.status) }} aria-hidden />
      <span className="bd-chatrow-t">{title}</span>
      {row.modelName && <span className="bd-chatrow-model"><i style={{ background: row.modelVar ?? 'var(--text-3)' }} aria-hidden />{row.modelName}</span>}
    </button>
  );
}

function AgentChip({ sessionKey, agentId, label, state, onOpen, showTitle }: { sessionKey: string; agentId: string; label: string; state: State; onOpen: () => void; showTitle: boolean }) {
  const s = state.sessions[sessionKey];
  const a = s?.subagents[agentId];
  const text = a?.reason ?? a?.description ?? label;
  const status: Status = a ? a.status : 'ended';
  const tip = a ? `${label}: ${text}${a.model ? ` · ${modelLabel(a.model)}` : ''} · ${status}` : `${label} (agent not loaded)`;
  return (
    <button type="button" className="bd-chip" title={tip} onClick={(e) => { e.stopPropagation(); onOpen(); }} onKeyDown={(e) => e.stopPropagation()} draggable={false}>
      <Bot size={11} className="shrink-0" style={{ color: statusColor(status) }} aria-hidden />
      {showTitle ? <span className="bd-chip-title">{text}</span> : <span className="bd-chip-meta">{status}</span>}
      {a?.model && <span className="bd-chip-meta">{modelLabel(a.model)}</span>}
    </button>
  );
}

/** One pending single-click open shared by all cards, so a keypress, blur or unmount elsewhere cancels it. */
let pendingOpen: number | undefined;
const cancelPendingOpen = () => { window.clearTimeout(pendingOpen); pendingOpen = undefined; };

export function Card(p: CardProps) {
  const { card, state, vault, grabbed, editing } = p;
  const links = useMemo(() => parseCardLinks(card.text), [card.text]);
  const { today, cfg, shown } = p;
  const show = (k: ShownKey) => shown.includes(k);
  const f = useMemo(() => parseFields(card.text), [card.text]);
  const rows = useMemo(() => chatRows(links.chats, state.sessions), [links.chats, state.sessions]);
  const foot = cardFoot(rows, Date.now());
  const meta = useMemo(() => parseCardMeta(card.text, today), [card.text, today]);
  const [first, ...rest] = card.text.split('\n');
  const title = stripCardMeta(first);
  const body = stripCardMeta(stripFields(card.text).split('\n').slice(1).join('\n'));
  const dueState = card.checked && meta.dueState === 'overdue' ? 'later' : meta.dueState;
  const badDue = badDueDate(card.text);
  const showDue = show('due');
  const dueName = showDue && meta.due && dueState ? `Due ${dueDateLabel(meta.due, today)}${dueState === 'overdue' ? ', overdue' : dueState === 'today' ? ', today' : ''}` : '';
  const badName = showDue && badDue ? `Due date ${badDue} is not a real day` : '';
  const dueNames = [dueName, badName].filter(Boolean).map((n) => `, d${n.slice(1)}`).join('');
  const ta = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = useState(card.text);
  const ended = useRef(false);
  useEffect(() => cancelPendingOpen, []);

  useEffect(() => {
    if (!editing) return;
    ended.current = false;
    setDraft(card.text);
    const el = ta.current;
    if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; }
  }, [editing, card.text]);

  useEscape(ta, editing, () => { if (!ended.current) { ended.current = true; p.onEditEnd(null); } });

  const openAgent = (key: string, agentId: string) => {
    p.onOpenChat(key);
    window.setTimeout(() => window.dispatchEvent(new CustomEvent('canopy:show-agent', { detail: { agentId, sessionKey: key } })), 300);
  };

  const label = cardLabel(card.text) || 'Untitled card';
  const fieldChips = (['priority', 'client', 'type', 'health'] as const).flatMap((k) => {
    const v = f[k];
    return show(k) && v ? [<FieldChip key={k} label={v} color={optColor(cfg, k, v)} title={`${k[0].toUpperCase()}${k.slice(1)}: ${v}`} />] : [];
  });
  const owners = show('owner') ? [f.owner, f.owner2].flatMap((n) => (n ? [<Avatar key={n} name={n} color={optColor(cfg, 'owner', n)} />] : [])) : [];
  const sizeBadge = show('size') && f.size != null ? <span className="bd-size" title={`Size ${f.size}`}>{f.size}</span> : null;
  const blockedMark = show('blocked') && f.blocked ? <span className="bd-blocked" title={f.reason ? `Blocked: ${f.reason}` : 'Blocked'} role="img" aria-label="Blocked"><Ban size={12} aria-hidden /></span> : null;

  const linkChips = [
    ...links.agents.map((a) => <AgentChip key={`a${a.key}/${a.agentId}`} showTitle sessionKey={a.key} agentId={a.agentId} label={a.label} state={state} onOpen={() => openAgent(a.key, a.agentId)} />),
    ...links.notes.map((n, i) => {
      const href = obsidianUrl(vault, n.target);
      const text = !title && !rows.length && !links.agents.length && i === 0 ? 'Open in Obsidian' : n.label;
      return href
        ? <a key={`n${n.target}`} className="bd-chip" href={href} title={`Open ${n.target} in Obsidian`} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} draggable={false}><FileText size={11} aria-hidden /><span className="bd-chip-title">{text}</span></a>
        : <span key={`n${n.target}`} className="bd-chip" title={n.target}><FileText size={11} aria-hidden /><span className="bd-chip-title">{text}</span></span>;
    }),
    ...meta.tags.map((t) => (
      <button key={`t${t}`} type="button" className="bd-chip bd-tag" style={{ '--tag-h': tagHue(t) } as React.CSSProperties} title={`#${t}`} aria-label={`Tag ${t}, filter by tag`}
        onClick={(e) => { e.stopPropagation(); p.onTagClick?.(t); }} onKeyDown={(e) => e.stopPropagation()} draggable={false}>
        <span className="bd-chip-title">{t}</span>
      </button>
    )),
  ];

  if (editing) {
    const finish = (save: boolean) => {
      if (ended.current) return;
      ended.current = true;
      p.onEditEnd(save ? draft.trim() : null);
    };
    return (
      <div className="bd-card cg-glass-sm is-editing" data-card-id={card.id} role="listitem">
        <textarea ref={ta} className="bd-card-input" value={draft} aria-label="Card text" rows={1}
          onChange={(e) => { setDraft(e.target.value); e.target.style.height = 'auto'; e.target.style.height = `${e.target.scrollHeight}px`; }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(true); }
          }}
          onBlur={() => finish(true)} />
      </div>
    );
  }

  return (
    <div
      className={`bd-card cg-glass-sm ${card.checked ? 'is-done' : ''} ${grabbed ? 'is-grabbed' : ''} ${p.open ? 'is-open' : ''} ${p.selected ? 'is-selected' : ''}`}
      aria-current={p.open || undefined}
      data-card-id={card.id}
      role="listitem"
      tabIndex={0}
      aria-label={`${label}${card.checked ? ', done' : ''}${p.selected ? ', selected' : ''}${dueNames}. ${p.position}${grabbed ? '. Grabbed, use arrow keys to move, Space to drop, Escape to cancel' : '. Press Space to pick up, Enter for details'}`}
      draggable={!editing}
      onDragStart={p.onDragStart}
      onDragEnd={p.onDragEnd}
      onKeyDown={(e) => { cancelPendingOpen(); if (e.target === e.currentTarget) p.onKeyDown(e); }}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) cancelPendingOpen(); }}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('button, a, textarea')) return;
        cancelPendingOpen();
        if (e.shiftKey || e.ctrlKey || e.metaKey) { e.preventDefault(); p.onSelectToggle(); return; }
        pendingOpen = window.setTimeout(p.onOpen, 220);
      }}
      onDoubleClick={(e) => { if ((e.target as HTMLElement).closest('button, a, textarea')) return; cancelPendingOpen(); p.onEditStart(); }}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); cancelPendingOpen(); e.currentTarget.querySelector<HTMLButtonElement>('.bd-card-more')?.click(); }}
    >
      <div className="bd-card-row">
        <button type="button" className={`bd-check ${card.checked ? 'is-on' : ''}`} aria-label={`Mark ${label} done`} aria-pressed={card.checked}
          onClick={(e) => { e.stopPropagation(); p.onToggle(); }} onKeyDown={(e) => e.stopPropagation()} draggable={false}>
          <Check size={10} strokeWidth={3} aria-hidden />
        </button>
        <div className="min-w-0 flex-1">
          <div className="bd-card-title" title={label}><span className="bd-card-gap" aria-hidden />{label}</div>
          {fieldChips.length > 0 || (showDue && ((meta.due && dueState) || badDue)) || sizeBadge || blockedMark || owners.length > 0 ? (
            <div className="bd-foot">
              <div className="bd-fields">{fieldChips.slice(0, FIELD_CAP)}{fieldChips.length > FIELD_CAP && <span className="bd-more" title={fieldChips.slice(FIELD_CAP).map((c) => c.props.title).join(', ')}>+{fieldChips.length - FIELD_CAP}</span>}</div>
              {showDue && meta.due && dueState && (
                <span className={`bd-due is-${dueState}`} aria-label={dueName} title={`Due ${meta.due}`}>
                  {dueState === 'overdue' ? <AlarmClock size={11} aria-hidden /> : <CalendarDays size={11} aria-hidden className="bd-due-ic" />}<span className="bd-due-t">{dueText(dueDateLabel(meta.due, today), dueState)}</span>
                </span>
              )}
              {showDue && badDue && (
                <span className="bd-due is-invalid" aria-label={badName} title={`@{${badDue}} is not a real day. Open the card to ${meta.due ? 'remove it' : 'pick a date'}.`}>
                  <CalendarX2 size={11} aria-hidden /><span className="bd-due-t">Not a date</span>
                </span>
              )}
              {sizeBadge}
              {blockedMark}
              {owners.length > 0 && <span className="bd-avatars">{owners}</span>}
            </div>
          ) : null}
          {rows.length > 0 && <div className="bd-chatrows">{rows.map((r) => <ChatRowButton key={r.key} row={r} onOpen={() => p.onOpenChat(r.key)} />)}</div>}
          {rows.length > 0 && (
            <div className="bd-meta">
              {foot.branch && <span className="bd-branch" title={`Branch ${foot.branch}`}><GitBranch size={11} aria-hidden /><span className="bd-branch-t">{foot.branch}</span></span>}
              <span className="bd-count">{foot.chats} chat{foot.chats === 1 ? '' : 's'}</span>
              {foot.age && <span className="bd-age" title="Last chat activity">{foot.age}</span>}
            </div>
          )}
          {linkChips.length > 0 ? (
            <div className="bd-chips">{linkChips.slice(0, CHIP_CAP)}{linkChips.length > CHIP_CAP && <span className="bd-more" title={`${linkChips.length - CHIP_CAP} more links and tags`}>+{linkChips.length - CHIP_CAP}</span>}</div>
          ) : null}
          {body && <div className="bd-card-body" title={body}>{body}</div>}
        </div>
        <ActionMenu label={`Card actions for ${label}`} className="bd-card-more" trigger={<MoreHorizontal size={13} aria-hidden />}
          entries={[...p.moves.map((m) => ({ label: `Move to ${m.title}`, icon: ArrowRightLeft, onSelect: m.onMove })), { label: 'Archive', icon: Archive, divider: true, onSelect: p.onArchive }, { label: 'Delete', hint: 'Del', icon: Trash2, danger: true, onSelect: p.onDelete }]} />
      </div>
    </div>
  );
}
