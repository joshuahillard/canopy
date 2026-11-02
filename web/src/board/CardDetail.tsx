import { useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Archive, Bot, Check, ExternalLink, FileText, Plus, Trash2, X } from 'lucide-react';
import type { State } from '../shared';
import { cleanTitle } from '../sessions';
import { statusColor } from '../StatusBadge';
import { Button } from '../ui/buttons';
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
}

const bodyOf = (text: string) => text.split('\n').slice(1).join('\n');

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
  const [raw, setRaw] = useState(false);
  const skip = useRef(false);

  // Keep drafts in step with outside edits (Obsidian merge, markdown toggle) while the field is not being typed in.
  useEffect(() => {
    const a = document.activeElement;
    if (a?.id !== `${id}-title`) setTitleDraft(title);
    if (a?.id !== `${id}-body`) setBodyDraft(body);
    if (a?.id !== `${id}-raw`) setRawDraft(card.text);
  }, [card.text, title, body, id]);

  // Caret at the end, not the whole title selected, so a stray keystroke cannot replace the title.
  useEffect(() => { const t = titleEl.current; t?.focus(); t?.setSelectionRange(t.value.length, t.value.length); }, []);

  // Latest text this sheet sent, so a blur commit followed by a close commit chains instead of overwriting.
  const textRef = useRef(card.text);
  useEffect(() => { textRef.current = card.text; }, [card.text]);
  const send = (t: string) => { if (t !== textRef.current) { textRef.current = t; p.onText(t); } };
  const withBody = (t: string) => (bodyDraft !== bodyOf(t) ? setCardBody(t, bodyDraft) : t);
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
          <input ref={titleEl} id={`${id}-title`} className="bd-detail-title" value={titleDraft} placeholder="Untitled card" aria-label="Card title"
            onChange={(e) => setTitleDraft(e.target.value)} onBlur={commitTitle}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commitTitle(); } escapeDrops(() => setTitleDraft(title))(e); }} />
        </div>

        <div className="bd-detail-row">
          <button type="button" className={`bd-detail-done ${card.checked ? 'is-on' : ''}`} aria-pressed={card.checked} onClick={p.onToggle}>
            <span className={`bd-check ${card.checked ? 'is-on' : ''}`} aria-hidden><Check size={10} strokeWidth={3} /></span>
            {card.checked ? 'Done' : 'Mark done'}
          </button>
          <label className="bd-detail-inline">
            <span className="bd-detail-label">List</span>
            <select className="bd-detail-select" value={p.listId} onChange={(e) => { if (e.target.value !== p.listId) p.onMove(e.target.value); }} aria-label="List">
              {p.lists.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}
            </select>
          </label>
        </div>

        <div className="bd-detail-field">
          <label htmlFor={`${id}-body`} className="bd-detail-label">Description</label>
          <textarea id={`${id}-body`} className="bd-detail-area" value={bodyDraft} rows={4} placeholder="Add a description" aria-label="Card description"
            onChange={(e) => setBodyDraft(e.target.value)} onBlur={commitBody} onKeyDown={escapeDrops(() => setBodyDraft(body))} />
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

        <div className="bd-detail-field">
          <label htmlFor={`${id}-due`} className="bd-detail-label">Due</label>
          <div className="bd-detail-row">
            <input ref={dueEl} id={`${id}-due`} type="date" className="bd-detail-select" value={meta.due ?? ''} aria-label="Due date" aria-describedby={badDue ? `${id}-bad-due` : undefined}
              onChange={(e) => p.onText(setCardDue(card.text, e.target.value || null))} />
            {meta.due && <Button variant="ghost" onClick={() => { p.onText(setCardDue(card.text, null)); dueEl.current?.focus(); }}>Clear</Button>}
            {badDue && <Button variant="ghost" onClick={() => { p.onText(setCardDue(card.text, meta.due)); dueEl.current?.focus(); }}>Remove bad date</Button>}
          </div>
          {badDue && <p id={`${id}-bad-due`} className="bd-detail-warn">{meta.due
            ? <>The card also says @{'{'}{badDue}{'}'}, which is not a real day, so the board ignores it.</>
            : <>The card says @{'{'}{badDue}{'}'}, which is not a real day. Pick a date to replace it.</>}</p>}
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
          <button type="button" className="bd-detail-toggle" aria-expanded={raw} aria-controls={`${id}-raw`} onClick={() => setRaw((r) => !r)}>Markdown</button>
          {raw && (
            <textarea id={`${id}-raw`} className="bd-detail-area bd-detail-raw" value={rawDraft} rows={5} aria-label="Card markdown" spellCheck={false}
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
