import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Archive, Bot, Check, ExternalLink, FileText, Plus, Trash2, X } from 'lucide-react';
import type { State } from '../shared';
import { cleanTitle } from '../sessions';
import { statusColor } from '../StatusBadge';
import { Button } from '../ui/buttons';
import { FIELD_KEYS, parseFields, setField, stripFields, type FieldKey } from './fields';
import type { BoardCfg, Opt } from './boardCfg';
import { GlassOverlay } from '../ui/GlassOverlay';
import { obsidianUrl, type VaultConfig } from '../vault/store';
import type { BoardCard } from './api';
import { badDueDate, cardLabel, parseCardLinks, parseCardMeta, setCardBody, setCardDue, setCardTags, setCardTitle, tagHue } from './cardText';

export interface CardDetailProps {
  card: BoardCard;
  listId: string;
  lists: { id: string; title: string }[];
  state: State;
  vault: VaultConfig;
  onText: (text: string) => void;
  onToggle: () => void;
  onMove: (listId: string) => void;
  onArchive: () => void;
  onDelete: () => void;
  onOpenChat: (key: string) => void;
  onClose: () => void;
  cfg: BoardCfg;
  today: string;
}

const bodyOf = (text: string) => stripFields(text).split('\n').slice(1).join('\n');
const FIELD_LINE = new RegExp(`^[ \t]*(${FIELD_KEYS.join('|')})::`);
/** Rebuilds the card as title, its field lines, then the given body, so editing the description never drops fields. */
const withBodyKeepingFields = (text: string, body: string) => {
  const [first, ...rest] = text.split('\n');
  const fields = rest.filter((l) => FIELD_LINE.test(l));
  const other = setCardBody(stripFields(text), body).split('\n').slice(1);
  return [first, ...fields, ...other].join('\n');
};

function Pick({ id, label, value, opts, onPick }: { id: string; label: string; value: string | null; opts: Opt[]; onPick: (v: string | null) => void }) {
  const known = !value || opts.some((o) => o.name === value);
  return (
    <div className="bd-detail-fld">
      <label htmlFor={id} className="bd-detail-label">{label}</label>
      <select id={id} className="st-input bd-detail-select" value={value ?? ''} onChange={(e) => onPick(e.target.value || null)}>
        <option value="">None</option>
        {!known && <option value={value!}>{value}</option>}
        {opts.map((o) => <option key={o.name} value={o.name}>{o.name}</option>)}
      </select>
    </div>
  );
}

/** Commits on blur or Enter, only after the user changed the field. Remounts when the stored value changes from outside.
 * A stored date a date input cannot show (not YYYY-MM-DD) shows as text, so leaving the field never erases it. */
function Typed({ id, label, value, type = 'text', multiline, onCommit, className }: { id: string; label: string; value: string | null; type?: string; multiline?: boolean; onCommit: (v: string | null) => void; className?: string }) {
  const touched = useRef(false);
  const commit = (el: HTMLInputElement | HTMLTextAreaElement) => {
    if (!touched.current) return;
    touched.current = false;
    const v = el.value.trim();
    if (v !== (value ?? '')) onCommit(v || null);
  };
  const shownType = type === 'date' && value && !/^\d{4}-\d{2}-\d{2}$/.test(value) ? 'text' : type;
  const onKey = (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (e.key === 'Escape') e.currentTarget.value = value ?? '';
    else if (e.key === 'Enter' && !multiline) { e.preventDefault(); commit(e.currentTarget); }
  };
  return (
    <label className={`bd-detail-fld ${className ?? ''}`} htmlFor={id}>
      <span className="bd-detail-label">{label}</span>
      {multiline
        ? <textarea key={value ?? ''} id={id} className="st-input bd-detail-area" rows={3} defaultValue={value ?? ''} onChange={() => { touched.current = true; }} onBlur={(e) => commit(e.currentTarget)} onKeyDown={onKey} />
        : <input key={value ?? ''} id={id} type={shownType} className="st-input bd-detail-select" defaultValue={value ?? ''} {...(type === 'number' ? { min: 0, step: 'any' } : {})} onChange={() => { touched.current = true; }} onBlur={(e) => commit(e.currentTarget)} onKeyDown={onKey} />}
    </label>
  );
}

/** Right side sheet with every field of one card. Each field commits on its own through the board's commit path. */
export function CardDetail(p: CardDetailProps) {
  const { card } = p;
  const id = useId();
  const titleEl = useRef<HTMLInputElement>(null);
  const dueEl = useRef<HTMLInputElement>(null);
  const links = useMemo(() => parseCardLinks(card.text), [card.text]);
  const meta = useMemo(() => parseCardMeta(card.text, '1970-01-01'), [card.text]);
  const badDue = badDueDate(card.text);
  const title = cardLabel(card.text);
  const body = bodyOf(card.text);
  const [titleDraft, setTitleDraft] = useState(title);
  const [bodyDraft, setBodyDraft] = useState(body);
  const [rawDraft, setRawDraft] = useState(card.text);
  const [tagDraft, setTagDraft] = useState('');
  // A date input reports '' while one part is being retyped; only a whole date is saved, and only Clear removes the due date and time.
  const [dueDraft, setDueDraft] = useState(meta.due ?? '');
  const [raw, setRaw] = useState(false);
  const skip = useRef(false);

  // Keep drafts in step with outside edits (Obsidian merge, markdown toggle) while the field is not being typed in.
  useEffect(() => {
    const a = document.activeElement;
    if (a?.id !== `${id}-title`) setTitleDraft(title);
    if (a?.id !== `${id}-body`) setBodyDraft(body);
    if (a?.id !== `${id}-raw`) setRawDraft(card.text);
    if (a?.id !== `${id}-due`) setDueDraft(meta.due ?? '');
  }, [card.text, title, body, id, meta.due]);

  // Caret at the end, not the whole title selected, so a stray keystroke cannot replace the title.
  useEffect(() => { const t = titleEl.current; t?.focus(); t?.setSelectionRange(t.value.length, t.value.length); }, []);

  // Latest text this sheet sent, so a blur commit followed by a close commit chains instead of overwriting.
  const textRef = useRef(card.text);
  useEffect(() => { textRef.current = card.text; }, [card.text]);
  const send = (t: string) => { if (t !== textRef.current) { textRef.current = t; p.onText(t); } };
  const withBody = (t: string) => (bodyDraft !== bodyOf(t) ? withBodyKeepingFields(t, bodyDraft) : t);
  const fields = useMemo(() => parseFields(card.text), [card.text]);
  const setF = (key: FieldKey, value: string | null) => send(setField(textRef.current, key, value));
  const commitTitle = () => { if (!skip.current) send(setCardTitle(textRef.current, titleDraft)); };
  const commitBody = () => { if (!skip.current) send(withBody(textRef.current)); };
  const commitRaw = () => { if (skip.current) return; const t = rawDraft.trim(); if (t && t !== card.text) send(t); else setRawDraft(card.text); };
  /** Every close path commits pending drafts once; Escape inside a field set skip and drops them. */
  const close = () => {
    if (!skip.current) {
      const r = rawDraft.trim();
      send(raw && r && r !== card.text ? r : withBody(setCardTitle(textRef.current, titleDraft)));
      skip.current = true;
    }
    p.onClose();
  };
  const addTag = () => {
    const t = tagDraft.replace(/^#/, '').trim();
    if (!t) return;
    const next = setCardTags(card.text, [...meta.tags, t]);
    if (next !== card.text) p.onText(next);
    setTagDraft('');
  };
  /** Escape in a field drops its draft and lets the overlay close. */
  const escapeDrops = (reset: () => void) => (e: React.KeyboardEvent) => { if (e.key === 'Escape') { skip.current = true; reset(); } };

  const openAgent = (key: string, agentId: string) => {
    p.onOpenChat(key);
    window.setTimeout(() => window.dispatchEvent(new CustomEvent('canopy:show-agent', { detail: { agentId, sessionKey: key } })), 300);
  };
  const linkCount = links.chats.length + links.agents.length + links.notes.length;

  return (
    <GlassOverlay open onClose={close} labelledBy={`${id}-h`} className="bd-detail">
      <header className="bd-detail-head">
        <h2 id={`${id}-h`} className="bd-detail-h" aria-label={`Card details: ${title || 'Untitled card'}`}>Card details</h2>
        <button type="button" className="nk-icon-btn" aria-label="Close card details" onClick={close}><X size={16} aria-hidden /></button>
      </header>
      <div className="bd-detail-body">
        <div className="bd-detail-field">
          <label htmlFor={`${id}-title`} className="bd-detail-label">Title</label>
          <input ref={titleEl} id={`${id}-title`} className="st-input bd-detail-title" value={titleDraft} placeholder="Untitled card" aria-label="Card title"
            onChange={(e) => setTitleDraft(e.target.value)} onBlur={commitTitle}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitTitle(); } escapeDrops(() => setTitleDraft(title))(e); }} />
        </div>

        <div className="st-row bd-detail-row">
          <button type="button" className={`bd-detail-done ${card.checked ? 'is-on' : ''}`} aria-pressed={card.checked} onClick={p.onToggle}>
            <span className={`bd-check ${card.checked ? 'is-on' : ''}`} aria-hidden><Check size={10} strokeWidth={3} /></span>
            {card.checked ? 'Done' : 'Mark done'}
          </button>
          <label className="bd-detail-inline">
            <span className="bd-detail-label">List</span>
            <select className="st-input bd-detail-select" value={p.listId} onChange={(e) => { if (e.target.value !== p.listId) p.onMove(e.target.value); }} aria-label="List">
              {p.lists.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
            </select>
          </label>
        </div>

        <div className="bd-detail-field">
          <label htmlFor={`${id}-body`} className="bd-detail-label">Description</label>
          <textarea id={`${id}-body`} className="st-input bd-detail-area" value={bodyDraft} rows={4} placeholder="Add a description" aria-label="Card description"
            onChange={(e) => setBodyDraft(e.target.value)} onBlur={commitBody} onKeyDown={escapeDrops(() => setBodyDraft(body))} />
        </div>

        <div className="bd-detail-field">
          <span className="bd-detail-label" id={`${id}-fields`}>Fields</span>
          <div className="bd-detail-grid" role="group" aria-labelledby={`${id}-fields`}>
            <Pick id={`${id}-owner`} label="Owner" value={fields.owner} opts={p.cfg.people} onPick={(v) => setF('owner', v)} />
            <Pick id={`${id}-owner2`} label="Second owner" value={fields.owner2} opts={p.cfg.people} onPick={(v) => setF('second-owner', v)} />
            <Pick id={`${id}-client`} label="Client" value={fields.client} opts={p.cfg.options.client} onPick={(v) => setF('client', v)} />
            <Pick id={`${id}-type`} label="Type" value={fields.type} opts={p.cfg.options.type} onPick={(v) => setF('type', v)} />
            <Pick id={`${id}-priority`} label="Priority" value={fields.priority} opts={p.cfg.options.priority} onPick={(v) => setF('priority', v)} />
            <div className="bd-detail-fld">
              <label htmlFor={`${id}-due`} className="bd-detail-label">Due</label>
              <div className="bd-detail-row">
                <input ref={dueEl} id={`${id}-due`} type="date" className="st-input bd-detail-select" value={dueDraft} aria-label="Due date" aria-describedby={badDue ? `${id}-bad-due` : undefined}
                  onChange={(e) => { setDueDraft(e.target.value); if (e.target.value) p.onText(setCardDue(card.text, e.target.value)); }}
                  onBlur={() => setDueDraft(meta.due ?? '')} />
                {meta.due && <Button variant="ghost" onClick={() => { setDueDraft(''); p.onText(setCardDue(card.text, null)); dueEl.current?.focus(); }}>Clear</Button>}
                {badDue && <Button variant="ghost" onClick={() => { p.onText(setCardDue(card.text, meta.due)); dueEl.current?.focus(); }}>Remove bad date</Button>}
              </div>
            </div>
            {badDue && <p id={`${id}-bad-due`} className="bd-detail-warn bd-detail-wide">{meta.due
              ? <>The card also says @{'{'}{badDue}{'}'}, which is not a real day, so the board ignores it.</>
              : <>The card says @{'{'}{badDue}{'}'}, which is not a real day. Pick a date to replace it.</>}</p>}
            <Pick id={`${id}-health`} label="Health" value={fields.health} opts={p.cfg.options.health} onPick={(v) => setF('health', v)} />
            <Typed id={`${id}-size`} label="Size (points)" type="number" value={fields.size == null ? null : String(fields.size)} onCommit={(v) => setF('size', v)} />
            <Typed id={`${id}-start`} label="Start" type="date" value={fields.start} onCommit={(v) => setF('start', v)} />
            <Typed id={`${id}-baseline`} label="Baseline due" type="date" value={fields.baseline} onCommit={(v) => setF('baseline-due', v)} />
            <Typed id={`${id}-review`} label="Next review" type="date" value={fields.review} onCommit={(v) => setF('next-review', v)} />
          </div>
          <Typed id={`${id}-accept`} label="Acceptance criteria" multiline value={fields.accept} onCommit={(v) => setF('acceptance', v)} />
          <div className="bd-detail-row">
            <button type="button" className={`bd-detail-done ${fields.blocked ? 'is-on' : ''}`} aria-pressed={fields.blocked} onClick={() => setF('blocked', fields.blocked ? null : 'yes')}>
              <span className={`bd-check ${fields.blocked ? 'is-on' : ''}`} aria-hidden><Check size={10} strokeWidth={3} /></span>
              {fields.blocked ? 'Blocked' : 'Mark blocked'}
            </button>
            {fields.blocked && <Typed id={`${id}-reason`} label="Reason" className="bd-detail-grow" value={fields.reason} onCommit={(v) => setF('blocked-reason', v)} />}
          </div>
          {fields.updated && <p className="bd-detail-meta">Updated {fields.updated}</p>}
        </div>

        <div className="bd-detail-field">
          <span className="bd-detail-label" id={`${id}-tags`}>Tags</span>
          <div className="bd-detail-tags" role="group" aria-labelledby={`${id}-tags`}>
            {meta.tags.map((t) => (
              <span key={t} className="bd-chip bd-tag bd-detail-tag" style={{ '--tag-h': tagHue(t) } as CSSProperties}>
                <span className="bd-chip-title">{t}</span>
                <button type="button" className="bd-detail-tag-x" aria-label={`Remove tag ${t}`} onClick={() => p.onText(setCardTags(card.text, meta.tags.filter((x) => x !== t)))}><X size={10} aria-hidden /></button>
              </span>
            ))}
            <span className="bd-detail-tag-add">
              <Plus size={12} aria-hidden />
              <input value={tagDraft} placeholder="Add tag" aria-label="Add tag, Enter adds" onChange={(e) => setTagDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } if (e.key === 'Escape') { skip.current = true; setTagDraft(''); } }} onBlur={() => { if (!skip.current) addTag(); }} />
            </span>
          </div>
        </div>

        {linkCount > 0 && (
          <div className="bd-detail-field">
            <span className="bd-detail-label" id={`${id}-links`}>Linked</span>
            <ul className="bd-detail-links" aria-labelledby={`${id}-links`}>
              {links.chats.map((c) => {
                const s = p.state.sessions[c.key];
                const name = c.label || (s ? cleanTitle(s.ask) : 'Chat');
                return <li key={`c${c.key}`}>
                  <span className="bd-chip-dot" style={{ background: statusColor(s ? s.status : 'ended') }} aria-hidden />
                  <span className="bd-detail-link-name">{name}</span>
                  {s && <span className="bd-detail-link-meta">{s.host} · {s.status}</span>}
                  <Button variant="ghost" icon={ExternalLink} onClick={() => p.onOpenChat(c.key)} aria-label={`Open chat ${name}`}>Open</Button>
                </li>;
              })}
              {links.agents.map((a) => {
                const ag = p.state.sessions[a.key]?.subagents[a.agentId];
                return <li key={`a${a.key}/${a.agentId}`}>
                  <Bot size={12} style={{ color: statusColor(ag ? ag.status : 'ended') }} aria-hidden />
                  <span className="bd-detail-link-name">{ag?.reason ?? ag?.description ?? a.label}</span>
                  {ag && <span className="bd-detail-link-meta">{ag.status}</span>}
                  <Button variant="ghost" icon={ExternalLink} onClick={() => openAgent(a.key, a.agentId)} aria-label={`Open agent ${a.label}`}>Open</Button>
                </li>;
              })}
              {links.notes.map((n) => {
                const href = obsidianUrl(p.vault, n.target);
                return <li key={`n${n.target}`}>
                  <FileText size={12} aria-hidden />
                  <span className="bd-detail-link-name">{n.label}</span>
                  {href && <a className="nk-btn nk-btn-ghost" href={href} aria-label={`Open ${n.target} in Obsidian`}><ExternalLink size={16} aria-hidden />Open</a>}
                </li>;
              })}
            </ul>
          </div>
        )}

        <div className="bd-detail-field">
          <button type="button" className="st-tab bd-detail-toggle" aria-expanded={raw} aria-controls={`${id}-raw`} onClick={() => setRaw((r) => !r)}>Markdown</button>
          {raw && (
            <textarea id={`${id}-raw`} className="st-input bd-detail-area bd-detail-raw" value={rawDraft} rows={5} aria-label="Card markdown" spellCheck={false}
              onChange={(e) => setRawDraft(e.target.value)} onBlur={commitRaw} onKeyDown={escapeDrops(() => setRawDraft(card.text))} />
          )}
        </div>
      </div>
      <footer className="bd-detail-foot">
        <Button icon={Archive} onClick={p.onArchive}>Archive</Button>
        <Button className="nk-btn-danger" icon={Trash2} onClick={p.onDelete}>Delete</Button>
      </footer>
    </GlassOverlay>
  );
}
