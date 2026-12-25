// Pure helpers for Kanban card text. Links follow the board API contract:
// chat  "[Title](<origin>/?chat=<key>)"
// agent "[Agent label](<origin>/?chat=<key>&agent=<agent_id>)"
// note  "[[Note path|Label]]"

export interface ChatLink { key: string; label: string }
export interface AgentLink { key: string; agentId: string; label: string }
export interface NoteLink { target: string; label: string }
export interface CardLinks { chats: ChatLink[]; agents: AgentLink[]; notes: NoteLink[] }

const MD_LINK = /\[([^\]]*)\]\(([^)\s]+)\)/g;
const WIKI_LINK = /\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/g;

export function parseCardLinks(text: string): CardLinks {
  const out: CardLinks = { chats: [], agents: [], notes: [] };
  for (const m of text.matchAll(MD_LINK)) {
    const label = m[1].trim();
    let url: URL;
    try { url = new URL(m[2], 'http://localhost'); } catch { continue; }
    const key = url.searchParams.get('chat');
    if (!key) continue;
    const agentId = url.searchParams.get('agent');
    if (agentId) out.agents.push({ key, agentId, label });
    else out.chats.push({ key, label });
  }
  for (const m of text.matchAll(WIKI_LINK)) {
    const target = m[1].trim();
    out.notes.push({ target, label: (m[2] ?? '').trim() || target });
  }
  return out;
}

/** Card text without its links, for display and search. */
export function stripCardLinks(text: string): string {
  return text
    .replace(MD_LINK, (_, label: string, url: string) => (/[?&]chat=/.test(url) ? '' : label))
    .replace(WIKI_LINK, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/^\s*[·•\-:]\s*|\s*[·•\-:]\s*$/g, '')
    .trim();
}

const safeLabel = (s: string) => s.replace(/[\r\n]+/g, ' ').replace(/[[\]]/g, '').trim() || 'Untitled';

export function chatCardText(title: string, key: string, origin: string): string {
  return `[${safeLabel(title)}](${origin}/?chat=${encodeURIComponent(key)})`;
}

export function agentCardText(label: string, key: string, agentId: string, origin: string): string {
  return `[${safeLabel(label)}](${origin}/?chat=${encodeURIComponent(key)}&agent=${encodeURIComponent(agentId)})`;
}

// Obsidian Kanban metadata: "#tag" and "@{YYYY-MM-DD}" with an optional "@@{HH:mm}".
export type DueState = 'overdue' | 'today' | 'soon' | 'later';
export interface CardMeta { tags: string[]; due: string | null; dueState: DueState | null }

const URL_TOKEN = /\bhttps?:\/\/\S+/g;
const TAG = /(^|\s)#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu;
const DATE = /@\{(\d{4}-\d{2}-\d{2})\}/g;
const TIME = /@@\{\d{1,2}:\d{2}\}/g;

const dayNumber = (ymd: string) => { const [y, m, d] = ymd.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86400000; };
// A real calendar day. A token like @{2026-13-01} sets no due date; the card flags it with badDueDate.
const realDay = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number);
  const t = new Date(0);
  t.setUTCFullYear(y, m - 1, d); // unlike Date.UTC, keeps years 0 to 99
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};
const realDates = (text: string) => [...text.matchAll(DATE)].filter((m) => realDay(m[1]));

export function parseCardMeta(text: string, today: string): CardMeta {
  const plain = text.replace(MD_LINK, '$1').replace(WIKI_LINK, '').replace(URL_TOKEN, '');
  const tags: string[] = [];
  for (const m of plain.matchAll(TAG)) if (!tags.includes(m[2])) tags.push(m[2]);
  const due = realDates(text)[0]?.[1] ?? null;
  let dueState: DueState | null = null;
  if (due) {
    const diff = dayNumber(due) - dayNumber(today);
    dueState = Number.isNaN(diff) ? null : diff < 0 ? 'overdue' : diff === 0 ? 'today' : diff <= 3 ? 'soon' : 'later';
  }
  return { tags, due: dueState ? due : null, dueState };
}

/** The day in the first date token that is not a real day ("2026-13-01"), also beside a real due date. */
export const badDueDate = (text: string): string | null =>
  [...text.matchAll(DATE)].find((m) => !realDay(m[1]))?.[1] ?? null;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Nov 4", or "Nov 4, 2027" when the due date is in another year than today. */
export function dueDateLabel(due: string, today: string): string {
  const [y, m, d] = due.split('-');
  return `${MONTHS[Number(m) - 1]} ${Number(d)}${y === today.slice(0, 4) ? '' : `, ${y}`}`;
}

/** Card text without links, tags or date tokens, for display. */
export function stripCardMeta(text: string): string {
  return stripCardLinks(text.replace(DATE, '').replace(TIME, '').replace(TAG, '$1').replace(/[ \t]+$/gm, ''));
}

/** Stable hue (0-359) for a tag so the same tag always gets the same color. */
export function tagHue(tag: string): number {
  let h = 2166136261;
  for (const ch of tag.toLowerCase()) h = Math.imul(h ^ ch.codePointAt(0)!, 16777619);
  return (h >>> 0) % 360;
}

// Setters. Each edits one part of the card text and keeps every other token in place.
const splitFirst = (text: string) => { const i = text.indexOf('\n'); return i < 0 ? [text, ''] : [text.slice(0, i), text.slice(i)]; };
const tidy = (line: string) => line.replace(/[ \t]{2,}/g, ' ').trim();
// A link or URL (kept), a tag at line start (dropped with one following space), or a tag after a space or tab (dropped with it).
const LINK_OR_TAG = /(\[\[[^\]]*\]\]|\[[^\]]*\]\([^)\s]+\)|\bhttps?:\/\/\S+)|^#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)[ \t]?|[ \t]#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gmu;

export const cardTitle = (text: string) => stripCardMeta(splitFirst(text)[0]);

// The link a link-only card is named after: chat, then agent, then note, as the board shows it.
function namingLink(first: string): { token: string; label: string; relabel: (l: string) => string } | null {
  const md = [...first.matchAll(MD_LINK)].filter((m) => /[?&]chat=/.test(m[2]));
  const m = md.find((x) => !/[?&]agent=/.test(x[2])) ?? md[0];
  if (m) return { token: m[0], label: m[1].trim(), relabel: (l) => `[${l.replace(/[[\]]/g, '')}](${m[2]})` };
  WIKI_LINK.lastIndex = 0;
  const w = WIKI_LINK.exec(first);
  WIKI_LINK.lastIndex = 0;
  if (w) return { token: w[0], label: (w[2] ?? '').trim() || w[1].trim(), relabel: (l) => `[[${w[1]}|${l.replace(/[[\]|]/g, '')}]]` };
  return null;
}

/** The name a card shows: its plain title, or the label of the link it is made of. */
export const cardLabel = (text: string) => cardTitle(text) || (namingLink(splitFirst(text)[0])?.label ?? '');

export function setCardTitle(text: string, title: string): string {
  title = title.replace(/[\r\n]+/g, ' ').trim();
  if (title === cardTitle(text)) return text;
  const [first, rest] = splitFirst(text);
  // A link-only card is renamed by relabelling its link, so the card stays one link.
  const naming = cardTitle(text) ? null : namingLink(first);
  if (naming) return title === naming.label || !title ? text : first.replace(naming.token, () => naming.relabel(title)) + rest;
  // Every link token stays. One whose visible text (non-chat label or bare URL) is in the new title takes that text's place.
  const tokens: [string, string][] = [
    ...[...first.matchAll(MD_LINK)].map((m): [string, string] => [m[0], /[?&]chat=/.test(m[2]) ? '' : m[1].trim()]),
    ...[...first.matchAll(WIKI_LINK)].map((m): [string, string] => [m[0], '']),
    ...(first.replace(MD_LINK, '').replace(WIKI_LINK, '').match(URL_TOKEN) ?? []).map((u): [string, string] => [u, u]),
  ];
  const links: string[] = [];
  for (const [token, shown] of tokens) {
    if (shown && title.includes(shown)) title = title.replace(shown, () => token);
    else links.push(token);
  }
  const tags = parseCardMeta(first, '1970-01-01').tags.map((t) => `#${t}`);
  const dates = [...first.matchAll(DATE), ...first.matchAll(TIME)].map((m) => m[0]);
  return tidy([...links, title, ...tags, ...dates].join(' ')) + rest;
}

export function setCardBody(text: string, body: string): string {
  body = body.replace(/\s+$/, '');
  return splitFirst(text)[0] + (body ? `\n${body}` : '');
}

export function setCardTags(text: string, tags: string[]): string {
  const want = [...new Set(tags.map((t) => t.replace(/[^\p{L}\p{N}_/-]/gu, '')).filter((t) => /[\p{L}_/-]/u.test(t)))];
  const out = text.replace(LINK_OR_TAG, (all, link, startTag, tag) => (link || want.includes(startTag ?? tag) ? all : ''));
  const have = parseCardMeta(out, '1970-01-01').tags;
  const add = want.filter((t) => !have.includes(t)).map((t) => `#${t}`).join(' ');
  let [first, rest] = splitFirst(out);
  if (add) {
    const d = first.search(/@\{\d{4}-\d{2}-\d{2}\}|@@\{\d{1,2}:\d{2}\}/);
    first = d < 0 ? `${first} ${add}` : `${first.slice(0, d)} ${add} ${first.slice(d)}`;
  }
  return tidy(first) + rest;
}

export function setCardDue(text: string, due: string | null): string {
  if (due === null) {
    const [first, rest] = splitFirst(text.replace(/[ \t]*(@\{\d{4}-\d{2}-\d{2}\}|@@\{\d{1,2}:\d{2}\})/g, ''));
    return tidy(first) + rest;
  }
  // The picked date takes the place of the due date, else of the first bad token; other bad tokens go.
  const target = realDates(text)[0]?.[1] ?? badDueDate(text);
  if (target) {
    let used = false;
    return text.replace(/([ \t]*)@\{(\d{4}-\d{2}-\d{2})\}/g, (all, space, ymd) => {
      if (!used && ymd === target) { used = true; return `${space}@{${due}}`; }
      return realDay(ymd) ? all : '';
    });
  }
  const [first, rest] = splitFirst(text);
  return tidy(`${first} @{${due}}`) + rest;
}

// Chat rows on a card: one per linked chat, read from the live session state.
export interface SessionLike { status: string; model: string | null; git_branch?: string | null; last_seen: string; ask: string | null }
export type RowStatus = 'working' | 'waiting' | 'done' | 'idle' | 'stale' | 'ended';
export interface ChatRow { key: string; label: string; ask: string | null; status: RowStatus; modelName: string | null; modelVar: string | null; branch: string | null; lastSeen: string | null }

const FAMILIES = ['opus', 'sonnet', 'haiku', 'fable', 'codex', 'grok', 'gemini'];

/** "claude-opus-5-5[1m]" becomes "Opus"; "gpt-6.1-sol" becomes "Sol"; "gpt-5" becomes "GPT". Null for no model. */
export function modelShort(id: string | null | undefined): { name: string; modelVar: string | null } | null {
  if (!id) return null;
  const base = id.replace(/\[.*\]$/, '').toLowerCase();
  const word = base.match(/opus|sonnet|haiku|fable|codex|grok|gemini|composer|astra|sol|luna/)?.[0];
  if (word) return { name: word[0].toUpperCase() + word.slice(1), modelVar: FAMILIES.includes(word) ? `var(--model-${word === 'gemini' ? 'antigravity' : word})` : null };
  if (/^(gpt|o\d)/.test(base)) return { name: 'GPT', modelVar: 'var(--model-codex)' };
  return { name: base.replace(/^claude-/, ''), modelVar: null };
}

/** A finished chat shows as done; one the board has not loaded shows as ended. */
export const rowStatus = (s: SessionLike | undefined): RowStatus =>
  !s ? 'ended' : s.status === 'ended' ? 'done' : (['working', 'waiting', 'idle', 'stale'].includes(s.status) ? (s.status as RowStatus) : 'idle');

/** "now", "12m", "3h", "yesterday", "5d". */
export function ageText(iso: string | null | undefined, nowMs: number): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(t)) return '';
  const min = Math.max(0, Math.floor((nowMs - t) / 60000));
  if (min < 1) return 'now';
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'yesterday' : `${d}d`;
}

export function chatRows(chats: ChatLink[], sessions: Record<string, SessionLike | undefined>): ChatRow[] {
  return chats.map((c) => {
    const s = sessions[c.key];
    const m = modelShort(s?.model);
    return { key: c.key, label: c.label, ask: s?.ask ?? null, status: rowStatus(s), modelName: m?.name ?? null, modelVar: m?.modelVar ?? null, branch: s?.git_branch || null, lastSeen: s?.last_seen ?? null };
  });
}

/** Footer facts: the branch of the most recently active chat that has one, the chat count, and the newest activity age. */
export function cardFoot(rows: ChatRow[], nowMs: number): { branch: string | null; chats: number; age: string } {
  const byRecent = [...rows].sort((a, b) => (Date.parse(b.lastSeen ?? '') || 0) - (Date.parse(a.lastSeen ?? '') || 0));
  return { branch: byRecent.find((r) => r.branch)?.branch ?? null, chats: rows.length, age: ageText(byRecent[0]?.lastSeen, nowMs) };
}
