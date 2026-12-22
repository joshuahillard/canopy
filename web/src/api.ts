import * as mock from './mock/sessionMock';
import type { HookEvent } from './shared';
import { localHost } from './machines';
import { TEAM, teamSocket } from './team';

export type PermissionMode = 'default' | 'acceptEdits' | 'plan' | 'auto' | 'bypassPermissions';
export const PERMISSION_MODES: PermissionMode[] = ['default', 'acceptEdits', 'plan', 'auto', 'bypassPermissions'];

export type LiveStatus = 'starting' | 'working' | 'idle' | 'waiting' | 'ended' | 'error';
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export interface SessionTokens { input: number; output: number; cacheRead: number; cacheWrite: number; cacheWrite1h?: number }

/** A server-managed session (GET /api/sessions, GET /api/sessions/:id). */
export interface LiveSessionInfo {
  id: string;
  cwd: string;
  host: string;            // defaults to the local machine when the server omits it
  model: string | null;
  /** The model that actually answered last; can differ from `model` (an alias, a switch or a fallback). */
  ranModel?: string | null;
  mode: PermissionMode | null;
  effort?: Effort | null;
  fast?: boolean;
  title: string | null;
  renamed: boolean;       // true once Josh renames the chat; his title beats the synopsis
  status: LiveStatus;
  archived: boolean;
  created: string;         // ISO
  updated: string;         // ISO
  claudeSessionId: string | null; // Claude's own session_id, matches hook Session.session_id
  account?: string | null; // connector account id; null is the default account
  canopy?: boolean;        // a habit run of a Canopy: shown under that Canopy, never in the chat list
  root?: string | null;    // project folder an imported chat files under when its cwd is outside it
  project?: string | null; // the project a moved chat files under when its hook row is gone from the state
}

/** Normalized stream events from WebSocket /ws/sessions/:id (snake or camel fields from the server are normalized by normalizeEvent). */
export type SessionEvent =
  | { type: 'start'; ts: string; model?: string; claudeSessionId?: string }
  | { type: 'user'; ts: string; text: string; attachments?: AttachmentMeta[] }
  | { type: 'text'; ts: string; text: string; delta: boolean; messageId?: string }
  | { type: 'tool_use'; ts: string; id: string; name: string; input: unknown }
  | { type: 'tool_result'; ts: string; toolUseId: string; content: string; isError: boolean }
  | { type: 'permission'; ts: string; requestId: string; toolName: string; input: unknown; reason?: string; toolUseId?: string }
  | { type: 'permission_answer'; ts: string; requestId: string; allow: boolean }
  | { type: 'result'; ts: string; isError: boolean; text?: string; costUsd?: number; durationMs?: number; tokens?: SessionTokens; model?: string; contextTokens?: number; contextWindow?: number }
  | { type: 'error'; ts: string; message: string }
  | { type: 'end'; ts: string; code?: number | null }
  | { type: 'message_start'; ts: string; messageId?: string }
  | { type: 'permission_cancel'; ts: string; requestId: string }
  | { type: 'status'; ts: string; status: LiveStatus; busy: boolean }
  | { type: 'title'; ts: string; title: string }
  | { type: 'handoff'; ts: string; from: HandoffSide; to: HandoffSide; brief?: string };

export type HandoffSide = { model: string; account?: string };

export type AttachmentMeta = { id: string; name: string; mime: string; size: number; kind: 'image' | 'file' };

export interface CreateSessionBody { cwd: string; model?: string; mode?: PermissionMode; effort?: Effort; fast?: boolean; prompt: string; title?: string; account?: string; attachments?: string[] }

export type OutboundMessage = { text: string; attachments?: string[]; attachmentMeta?: AttachmentMeta[] };

/** True when the page runs with ?mock=1; every call below then goes to mock/sessionMock.ts. */
export const MOCK_SESSIONS: boolean = new URLSearchParams(location.search).get('mock') === '1';
/** Sidebar/tab key for a server-managed session with no hook session yet. */
export function liveKey(id: string): string { return `live:${id}`; }
export function liveIdFromKey(key: string | null | undefined): string | null {
  return key && key.startsWith('live:') ? key.slice(5) : null;
}

type Rec = Record<string, any>;
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);

/** Splits a socket frame into raw events: replay -> events[], event -> [event], else the frame itself. */
export function unwrapFrame(raw: unknown): unknown[] {
  const r = raw as Rec | null;
  if (r && typeof r === 'object') {
    if (r.type === 'replay') return Array.isArray(r.events) ? r.events : [];
    if (r.type === 'event') return [r.event];
  }
  return [raw];
}

function mapStatus(v: unknown): LiveStatus {
  if (v === 'running') return 'working';
  if (v === 'stopped') return 'ended';
  return STATUSES.includes(v as LiveStatus) ? (v as LiveStatus) : 'idle';
}

export function normalizeEvent(raw: unknown): SessionEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Rec;
  const ts: string = str(r.ts) ?? new Date().toISOString();
  switch (r.type) {
    case 'init':
    case 'start':
      return { type: 'start', ts, model: str(r.model), claudeSessionId: str(r.claudeSessionId) ?? str(r.session_id) };
    case 'message_start':
      return { type: 'message_start', ts, messageId: str(r.messageId) ?? str(r.message_id) };
    case 'text_delta':
      return { type: 'text', ts, text: str(r.text) ?? '', delta: true, messageId: str(r.messageId) ?? str(r.message_id) };
    case 'assistant_text':
      return { type: 'text', ts, text: str(r.text) ?? '', delta: false, messageId: str(r.messageId) ?? str(r.message_id) };
    case 'permission_cancel':
      return { type: 'permission_cancel', ts, requestId: str(r.requestId) ?? str(r.request_id) ?? '' };
    case 'status':
      return { type: 'status', ts, status: mapStatus(r.status), busy: !!r.busy };
    case 'title':
      return { type: 'title', ts, title: str(r.title) ?? '' };
    case 'handoff': {
      const side = (v: unknown): HandoffSide => { const o = (v && typeof v === 'object' ? v : {}) as Rec; return { model: str(o.model) ?? '', account: str(o.account) }; };
      return { type: 'handoff', ts, from: side(r.from), to: side(r.to), brief: str(r.brief) };
    }
    // The server keeps a queued message and runs it itself; thinking is not shown.
    case 'thinking':
    case 'thinking_delta':
    case 'queued':
      return null;
    case 'permission_response':
      return { type: 'permission_answer', ts, requestId: str(r.requestId) ?? str(r.request_id) ?? '', allow: r.allow === true };
    case 'user': {
      const attachments = Array.isArray(r.attachments) ? r.attachments.filter((a) => a && typeof a === 'object').map((a) => {
        const o = a as Rec;
        const id = str(o.id);
        if (!id) return null;
        return { id, name: str(o.name) ?? 'file', mime: str(o.mime) ?? 'application/octet-stream', size: typeof o.size === 'number' ? o.size : 0, kind: o.kind === 'image' ? 'image' as const : 'file' as const };
      }).filter((x): x is AttachmentMeta => !!x) : undefined;
      return { type: 'user', ts, text: str(r.text) ?? '', ...(attachments?.length ? { attachments } : {}) };
    }
    case 'text': {
      const delta = r.delta === true || typeof r.delta === 'string' || r.partial === true;
      return { type: 'text', ts, text: str(r.text) ?? str(r.delta) ?? '', delta, messageId: str(r.messageId) ?? str(r.message_id) };
    }
    case 'tool_use':
      return { type: 'tool_use', ts, id: str(r.id) ?? str(r.tool_use_id) ?? '', name: str(r.name) ?? str(r.tool_name) ?? '', input: r.input };
    case 'tool_result': {
      const c = r.content;
      const content = typeof c === 'string' ? c
        : Array.isArray(c) && c.every((b) => b && b.type === 'text')
          ? c.map((b) => b.text).join('\n')
          : JSON.stringify(c);
      return { type: 'tool_result', ts, toolUseId: str(r.toolUseId) ?? str(r.tool_use_id) ?? '', content, isError: !!(r.isError ?? r.is_error) };
    }
    case 'permission_request':
    case 'permission':
      return { type: 'permission', ts, requestId: str(r.requestId) ?? str(r.request_id) ?? str(r.id) ?? '', toolName: str(r.toolName) ?? str(r.tool_name) ?? str(r.name) ?? '', input: r.input, reason: str(r.reason), toolUseId: str(r.toolUseId) ?? str(r.tool_use_id) };
    case 'result': {
      const sub = str(r.subtype);
      const usage = r.tokens ?? r.usage;
      const metric = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
      const count = (value: unknown) => metric(value) ?? 0;
      return {
        type: 'result', ts,
        isError: !!(r.isError ?? r.is_error) || (!!sub && sub.startsWith('error')),
        text: str(r.text) ?? str(r.result),
        costUsd: metric(r.costUsd ?? r.total_cost_usd),
        durationMs: metric(r.durationMs ?? r.duration_ms),
        model: str(r.model),
        contextTokens: metric(r.contextTokens), contextWindow: metric(r.contextWindow),
        tokens: usage && typeof usage === 'object' ? {
          input: count(usage.input ?? usage.input_tokens),
          output: count(usage.output ?? usage.output_tokens),
          cacheRead: count(usage.cacheRead ?? usage.cache_read_input_tokens),
          cacheWrite: count(usage.cacheWrite ?? usage.cache_creation?.ephemeral_5m_input_tokens
            ?? Math.max(0, count(usage.cache_creation_input_tokens) - count(usage.cache_creation?.ephemeral_1h_input_tokens))),
          cacheWrite1h: count(usage.cacheWrite1h ?? usage.cache_creation?.ephemeral_1h_input_tokens),
        } : undefined,
      };
    }
    case 'error':
      return { type: 'error', ts, message: str(r.message) ?? str(r.error) ?? 'Error' };
    case 'end':
      return { type: 'end', ts, code: r.code };
    default:
      return null;
  }
}

async function http(method: string, url: string, body?: unknown): Promise<any> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  if (!res.ok) {
    let msg = text;
    try { const e = JSON.parse(text)?.error; if (typeof e === 'string' && e) msg = e; } catch { /* plain text */ }
    throw Object.assign(new Error(msg || `${res.status} ${res.statusText}`), { status: res.status });
  }
  if (!text) return undefined;
  try { return JSON.parse(text); } catch { return undefined; }
}

interface PollStore<T> {
  getSnapshot: () => T | null;
  subscribe: (listener: () => void) => () => void;
  refresh: () => Promise<void>;
  /** True once the first request has finished, with or without data. */
  settled: () => boolean;
}

export interface EventCursor { since: string; offset: string }

export async function listEvents(cursor: EventCursor, filters: Record<string, string> = {}, signal?: AbortSignal): Promise<{ events: HookEvent[]; cursor: EventCursor }> {
  const query = new URLSearchParams({ ...filters, ...cursor, limit: '2000' });
  const response = await fetch(`api/events?${query}`, { signal });
  if (!response.ok) throw new Error(`History: ${response.status}`);
  const events: HookEvent[] = await response.json();
  return {
    events,
    cursor: events.length ? { since: events.at(-1)!.ts, offset: response.headers.get('x-events-offset') ?? '0' } : cursor,
  };
}

const pollStores = new Map<string, PollStore<unknown>>();

/** A single visibility-aware request loop per route, shared by all hook consumers. */
export function sharedPollStore<T>(url: string, everyMs: number, load?: () => Promise<T>): PollStore<T> {
  const key = url.replace(/^\//, '');
  const cached = pollStores.get(key);
  if (cached) return cached as PollStore<T>;
  const interval = key === 'api/sessions' ? 5000 : key === 'api/titles' ? 30_000 : key === 'api/metrics' ? 10_000 : everyMs;
  let value: T | null = null;
  let last = 0;
  let pending: Promise<void> | null = null;
  let stale = false;
  let followUp: Promise<void> | null = null;
  // A refresh asked for while the tab was hidden runs as soon as it shows again.
  let due = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const schedule = () => {
    clearTimeout(timer);
    if (listeners.size && !document.hidden) timer = setTimeout(() => void refresh(), Math.max(0, last + interval - Date.now()));
  };
  const refresh = (): Promise<void> => {
    if (document.hidden) { due = true; return Promise.resolve(); }
    due = false;
    // A refresh asked for mid-request means something changed since it began: drop that answer and ask again.
    if (pending) { stale = true; return followUp ??= pending.then(() => { followUp = null; return refresh(); }); }
    clearTimeout(timer);
    pending = (load ? load() : http('GET', key) as Promise<T>)
      .then(next => { if (!stale) value = next; }, () => { /* Keep the last successful snapshot. */ })
      .finally(() => { last = Date.now(); pending = null; stale = false; for (const listener of listeners) listener(); if (due && !document.hidden) void refresh(); else schedule(); });
    return pending;
  };
  const visibility = () => {
    clearTimeout(timer);
    if (!document.hidden && !pending) {
      if (due || Date.now() - last >= interval) void refresh();
      else schedule();
    }
  };
  const store: PollStore<T> = {
    getSnapshot: () => value,
    refresh,
    settled: () => last > 0,
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1) {
        document.addEventListener('visibilitychange', visibility);
        visibility();
      }
      return () => {
        listeners.delete(listener);
        if (!listeners.size) {
          clearTimeout(timer);
          document.removeEventListener('visibilitychange', visibility);
        }
      };
    },
  };
  pollStores.set(key, store);
  return store;
}

const sid = (id: string) => `api/sessions/${encodeURIComponent(id)}`;
const STATUSES: LiveStatus[] = ['starting', 'working', 'idle', 'waiting', 'ended', 'error'];

function toInfo(j: Rec): LiveSessionInfo {
  const created = str(j.created) ?? str(j.created_at) ?? str(j.started) ?? new Date().toISOString();
  return {
    id: String(j.id),
    cwd: str(j.cwd) ?? '',
    host: str(j.host) ?? localHost(),
    model: str(j.model) ?? null,
    mode: (str(j.mode) as PermissionMode | undefined) ?? null,
    effort: (str(j.effort) as Effort | undefined) ?? null,
    fast: !!j.fast,
    title: str(j.title) ?? null,
    renamed: !!j.renamed,
    status: mapStatus(j.status),
    archived: !!j.archived,
    created,
    updated: str(j.last) ?? str(j.updated) ?? str(j.updated_at) ?? str(j.last_seen) ?? created,
    claudeSessionId: str(j.claude_session_id) ?? str(j.claudeSessionId) ?? str(j.sessionId) ?? null,
    account: str(j.account) ?? null,
    root: str(j.root) ?? null,
    project: str(j.project) ?? null,
    canopy: !!j.canopy,
  };
}

/** truncated: the folder holds more subfolders than the server lists (500). */
export interface DirListing { path: string; parent: string | null; home: string; sep: string; entries: { name: string; path: string }[]; roots: string[]; truncated?: boolean; suggestions?: { name: string; path: string }[] }
/** Subfolders of a folder on the machine running Canopy. An empty path means the home folder. */
export async function listDirs(path: string): Promise<DirListing> {
  return http('GET', `api/fs/dirs?path=${encodeURIComponent(path)}`);
}

/** Opens the system folder window on the PC that runs Canopy. Resolves null when closed; throws when this client cannot open it. */
export async function pickFolder(start: string): Promise<string | null> {
  // No timeout: the window stays open until the user chooses.
  const res = await fetch('api/fs/pick', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ start }) });
  if (!res.ok) throw new Error(String(res.status));
  return (await res.json()).path;
}

export async function createSession(body: CreateSessionBody): Promise<{ id: string }> {
  if (MOCK_SESSIONS) return mock.mockCreate(body);
  const j = await http('POST', 'api/sessions', body);
  return { id: String(j.id) };
}

export function attachmentDownloadUrl(sessionId: string, attId: string): string {
  return `api/sessions/${encodeURIComponent(sessionId)}/attachments/${encodeURIComponent(attId)}`;
}

export async function uploadAttachment(file: File, chatId = '', onProgress?: (pct: number) => void): Promise<AttachmentMeta> {
  const q = new URLSearchParams({ name: file.name, chat: chatId });
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const timer = setTimeout(() => { xhr.abort(); reject(new Error('Upload timed out')); }, 120_000);
    xhr.open('POST', `api/attachments?${q}`);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
    };
    xhr.onload = () => {
      clearTimeout(timer);
      const text = xhr.responseText ?? '';
      if (xhr.status < 200 || xhr.status >= 300) {
        let msg = text;
        try { const er = JSON.parse(text)?.error; if (typeof er === 'string' && er) msg = er; } catch { /* plain */ }
        reject(Object.assign(new Error(msg || `${xhr.status}`), { status: xhr.status }));
        return;
      }
      try { resolve(JSON.parse(text) as AttachmentMeta); } catch { reject(new Error('Bad upload response')); }
    };
    xhr.onerror = () => { clearTimeout(timer); reject(new Error('Upload failed')); };
    xhr.onabort = () => { clearTimeout(timer); reject(new Error('Upload aborted')); };
    xhr.send(file);
  });
}

export async function deleteAttachment(id: string, chatId = ''): Promise<void> {
  const q = chatId ? `?chat=${encodeURIComponent(chatId)}` : '';
  const res = await fetch(`api/attachments/${encodeURIComponent(id)}${q}`, { method: 'DELETE', signal: AbortSignal.timeout(15_000) });
  if (!res.ok && res.status !== 404) {
    const text = await res.text();
    throw new Error(text || `${res.status}`);
  }
}
/** Stops this chat and starts a new one on another model or account, seeded with the conversation. Returns the new chat's id. */
export async function transferSession(id: string, body: { model: string; account?: string }): Promise<{ id: string }> {
  const j = await http('POST', `${sid(id)}/transfer`, body);
  return { id: String(j.id) };
}
export async function sendMessage(id: string, msg: string | OutboundMessage, steer = false): Promise<void> {
  const body = typeof msg === 'string' ? { text: msg } : { text: msg.text, ...(msg.attachments?.length ? { attachments: msg.attachments } : {}) };
  if (MOCK_SESSIONS) return mock.mockSend(id, body);
  await http('POST', `${sid(id)}/send`, steer ? { ...body, steer } : body);
}
export async function answerPermission(id: string, requestId: string, allow: boolean, message?: string, input?: unknown): Promise<void> {
  if (MOCK_SESSIONS) return mock.mockPermission(id, requestId, allow, message);
  await http('POST', `${sid(id)}/permission`, { requestId, allow, message, input });
}
export async function stopSession(id: string): Promise<void> {
  if (MOCK_SESSIONS) return mock.mockStop(id);
  await http('POST', `${sid(id)}/stop`, {});
}
export async function archiveSession(id: string): Promise<void> {
  if (MOCK_SESSIONS) return mock.mockArchive(id);
  await http('POST', `${sid(id)}/archive`, {});
}
export async function unarchiveSession(id: string): Promise<void> {
  if (MOCK_SESSIONS) return mock.mockUnarchive(id);
  await http('POST', `${sid(id)}/unarchive`, {});
}
/** POST /api/chats/delete: removes the chat's transcript and any Canopy session data for good. `key` is the sidebar row key. */
export async function deleteChatForever(key: string): Promise<void> {
  if (MOCK_SESSIONS) return;
  await http('POST', 'api/chats/delete', { key });
}
/** PATCH /api/sessions/:id. Model and mode apply on the next spawn or resume; title renames the session. */
export async function updateSession(id: string, patch: { title?: string; model?: string; mode?: PermissionMode; effort?: Effort; fast?: boolean }): Promise<void> {
  if (MOCK_SESSIONS) return mock.mockUpdate(id, patch);
  await http('PATCH', sid(id), patch);
}
export function renameSession(id: string, title: string): Promise<void> {
  return updateSession(id, { title });
}
/** Short synopsis titles by session key, written by the server titler. */
export async function listTitles(): Promise<Record<string, string>> {
  return MOCK_SESSIONS ? {} : http('GET', 'api/titles');
}
export async function listSessions(): Promise<LiveSessionInfo[]> {
  const j = MOCK_SESSIONS ? mock.mockList() : await http('GET', 'api/sessions');
  const arr: Rec[] = Array.isArray(j) ? j : Array.isArray(j?.sessions) ? j.sessions : [];
  return arr.map(toInfo);
}

export interface SessionHandoffBody {
  to: string;
  id?: string;
  source?: { host: string; session_id: string; cwd: string; title?: string };
  skipGit?: boolean;
}

export class HandoffError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.name = 'HandoffError';
    this.code = code;
  }
}

/** POST /api/sessions/handoff. Returns the session view on the target machine. */
export async function sessionHandoff(body: SessionHandoffBody): Promise<LiveSessionInfo> {
  if (MOCK_SESSIONS) throw new HandoffError('Handoff is not available in mock mode');
  const res = await fetch('api/sessions/handoff', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    // No client timeout: a move runs many git, ssh and scp steps, and the server finishes it either way.
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let j: Rec = {};
  try { j = text ? JSON.parse(text) : {}; } catch { /* plain text */ }
  if (!res.ok) throw new HandoffError(str(j.error) || text || `Handoff failed: ${res.status}`, str(j.code));
  return toInfo(j);
}
/** Opens the session stream: real WebSocket at ws(s)://<host>/ws/sessions/:id, or the mock socket. */
export function openSessionSocket(id: string): WebSocket {
  if (MOCK_SESSIONS) return mock.mockSocket(id);
  if (TEAM) return teamSocket(id);
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const dir = location.pathname.slice(0, location.pathname.lastIndexOf('/') + 1);
  return new WebSocket(`${proto}//${location.host}${dir}ws/sessions/${encodeURIComponent(id)}`);
}
