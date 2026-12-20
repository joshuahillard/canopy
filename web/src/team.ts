// Team mode: the same web app served by the team server (server/team/app.mjs), which adds
// <meta name="canopy-team">. The app keeps calling its local API; this file maps those calls onto the team
// routes, answers local-only reads with empty values, and turns the team event stream into chat socket frames.
import { useSyncExternalStore } from 'react';
import { MODELS } from './models';
import { localHost } from './machines';
import { emptyState } from './shared';

type Rec = Record<string, any>;

export const TEAM = typeof document !== 'undefined' && !!document.querySelector('meta[name="canopy-team"]');

/** A team event (server/sandbox/runner.mjs) as the raw local event normalizeEvent reads. Other kinds keep their seq. */
export function toLocalEvent(e: Rec): Rec {
  const base = { seq: e.seq, ts: e.ts };
  switch (e.kind) {
    case 'user': return { ...base, type: 'user', text: e.text };
    case 'text': return { ...base, type: 'assistant_text', text: e.text, messageId: `m${e.seq}` };
    case 'tool': return { ...base, type: 'tool_use', id: `t${e.seq}`, name: e.name, input: e.input ?? {} };
    case 'result': return { ...base, type: 'result', text: e.text, isError: e.isError === true };
    case 'error': return { ...base, type: 'error', message: e.message };
    case 'status': return { ...base, type: 'status', status: e.status, busy: e.status === 'running' };
    // exit is one agent process closing (codex and cursor close after every turn), not the chat ending.
    default: return { ...base, type: `team_${e.kind}` };
  }
}

/** A team session row as the local session shape. A running pod is idle until its stream says otherwise. */
export function toLocalSession(r: Rec): Rec {
  return {
    id: r.id, cwd: r.repo ?? '', title: r.title ?? null, model: r.model ?? null,
    status: r.status === 'running' ? 'idle' : r.status, created: r.createdAt, updated: r.endedAt ?? r.createdAt,
  };
}

/** The local new-chat body as the team one: the agent follows the model and the folder field holds the repo URL. */
export function toTeamCreate(b: Rec): Rec {
  const repo = typeof b.cwd === 'string' && b.cwd.trim() ? b.cwd.trim() : undefined;
  const agent = MODELS.find((m) => m.id === b.model)?.engine ?? 'claude';
  return { agent, prompt: b.prompt, ...(b.model && { model: b.model }), ...(repo && { repo }) };
}

/** Each agent's permission mode; the admin sets it per agent and chats cannot change it. */
export const agentModes: Record<string, string> = {};

/** Enabled team agents as the engines list the model picker reads, all on one host. */
export function toEngines(agents: { name: string; enabled: boolean; permissionMode?: string }[], host: string): Rec {
  for (const a of agents) if (a.permissionMode) agentModes[a.name] = a.permissionMode;
  const engines = Object.fromEntries(agents.filter((a) => a.enabled).map((a) => [a.name, {
    version: '', models: MODELS.filter((m) => m.engine === a.name).map(({ id, label, blurb }) => ({ id, label, blurb })),
  }]));
  return { updated: null, hosts: { [host]: { ok: true, engines } } };
}

// Local-only reads the shell makes at start; the team server has none of these.
const EMPTY: Record<string, unknown> = {
  'api/automations': { automations: [], max: 0 }, 'api/canopies': { canopies: [] }, 'api/connectors': [],
  'api/connectors/inbox-seen': {}, 'api/events': [], 'api/harness-updates': { updates: [] }, 'api/titles': {},
  'api/projects': { local: '', imported: null, editor: null, projects: [] }, 'api/themes': { themes: [], only: null },
  'api/version': {},
};
const TEAM_ROUTE = /^api\/(me|agents|audit|sessions)(\/|$)/;
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const JSON_INIT = (method: string, body: unknown): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export function teamFetch(native: typeof fetch): typeof fetch {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    const path = url.pathname.replace(/^\//, '');
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    const body = () => (typeof init?.body === 'string' ? JSON.parse(init.body) : {});
    const call = async (p: RequestInfo | URL, i?: RequestInit) => {
      const r = await native(p, i);
      if (r.status === 401) location.assign(`auth/login?next=${encodeURIComponent(location.pathname + location.search)}`);
      return r;
    };
    const json = async (p: string) => { const r = await call(p); return r.ok ? r.json() : Promise.reject(r); };
    const session = path.match(/^api\/sessions\/([^/]+)(?:\/(send|stop))?$/);
    try {
      if (method === 'GET' && path in EMPTY) return reply(200, EMPTY[path]);
      if (method === 'GET' && path === 'api/engines') return reply(200, toEngines(await json('api/agents'), localHost()));
      if (path === 'api/sessions' && method === 'GET') return reply(200, (await json('api/sessions')).map(toLocalSession));
      if (path === 'api/sessions' && method === 'POST') return call('api/sessions', JSON_INIT('POST', toTeamCreate(body())));
      if (session?.[2] === 'send' && method === 'POST') return call(`api/sessions/${session[1]}/prompt`, JSON_INIT('POST', { text: body().text }));
      // The team server has no turn interrupt; stop ends the chat and its pod.
      if (session?.[2] === 'stop' && method === 'POST') return call(`api/sessions/${session[1]}`, JSON_INIT('DELETE', {}));
      if (session && !session[2] && method === 'GET') {
        const s = await json(path);
        return reply(200, { ...s, transcript: s.events.map(toLocalEvent) });
      }
      if (TEAM_ROUTE.test(path) || !path.startsWith('api/')) return call(input, init);
      return reply(404, { error: 'Not available on the team server' });
    } catch (e) {
      if (e instanceof Response) return e;
      throw e;
    }
  };
}

/** The signed-in team user from api/me. */
export interface TeamMe { sub: string; email?: string; name?: string; role: string; can: { startSession: boolean; readAllSessions: boolean; readAudit: boolean } }
let me: TeamMe | null = null;
const meSubs = new Set<() => void>();
export const useTeamMe = () => useSyncExternalStore((f) => { meSubs.add(f); return () => { meSubs.delete(f); }; }, () => me);
export const signOut = () => fetch('auth/logout', JSON_INIT('POST', {})).finally(() => location.assign('./'));

/** The audit page, open at ?view=audit. */
const auditUrl = () => new URLSearchParams(location.search).get('view') === 'audit';
let auditOpen = typeof window !== 'undefined' && auditUrl();
const auditSubs = new Set<() => void>();
const setAudit = (next: boolean) => { auditOpen = next; auditSubs.forEach((f) => f()); };
if (typeof window !== 'undefined') window.addEventListener('popstate', () => setAudit(auditUrl()));
export const useAuditRoute = () => useSyncExternalStore((f) => { auditSubs.add(f); return () => { auditSubs.delete(f); }; }, () => auditOpen);
export function openAudit() { if (!auditUrl()) history.pushState(null, '', '?view=audit'); setAudit(true); }
/** Called by app navigation. The caller owns the URL. */
export function closeAudit() { if (auditOpen) setAudit(false); }

/** The chat socket for a team session: a replay frame from the stored events, then live events from the SSE stream. */
export function teamSocket(id: string): WebSocket {
  const sid = `api/sessions/${encodeURIComponent(id)}`;
  let es: EventSource | null = null;
  const deliver = (frame: unknown) => ws.onmessage?.({ data: JSON.stringify(frame) });
  const ws: Rec = {
    readyState: 0, onopen: null, onmessage: null, onclose: null, onerror: null,
    send() {}, addEventListener() {}, removeEventListener() {},
    close() {
      if (ws.readyState === 3) return;
      ws.readyState = 3;
      es?.close();
      ws.onclose?.({ type: 'close', code: 1000 });
    },
  };
  void fetch(sid).then((r) => (r.ok ? r.json() : Promise.reject(r))).then((s: Rec) => {
    if (ws.readyState === 3) return;
    ws.readyState = 1;
    ws.onopen?.({ type: 'open' });
    const status = [...s.events].reverse().find((e: Rec) => e.kind === 'status')?.status;
    deliver({ type: 'replay', events: s.transcript, busy: status === 'running' });
    es = new EventSource(`${sid}/stream?after=${s.events.at(-1)?.seq ?? 0}`);
    es.addEventListener('event', (m) => deliver({ type: 'event', event: toLocalEvent(JSON.parse((m as MessageEvent).data)) }));
    // useSession reconnects after a close and gets a fresh replay.
    es.onerror = () => ws.close();
  }).catch(() => ws.onerror?.({ type: 'error' }));
  return ws as unknown as WebSocket;
}

if (TEAM) {
  window.fetch = teamFetch(window.fetch.bind(window));
  void fetch('api/me').then((r) => (r.ok ? r.json() : null)).then((m) => { me = m; meSubs.forEach((f) => f()); });
  // The hook event stream is local-only; give its readers an open stream with one empty state and nothing after.
  const NativeES = window.EventSource;
  const quiet = () => {
    const es: Rec = {
      readyState: 1, onopen: null, onmessage: null, onerror: null, removeEventListener() {},
      close() { es.readyState = 2; },
      addEventListener(type: string, fn: (e: unknown) => void) {
        if (type === 'state') setTimeout(() => es.readyState === 1 && fn({ data: JSON.stringify(emptyState()) }));
      },
    };
    setTimeout(() => es.readyState === 1 && es.onopen?.({ type: 'open' }));
    return es;
  };
  window.EventSource = function (url: string | URL, init?: EventSourceInit) {
    return /(^|\/)api\/stream(\?|$)/.test(String(url)) ? quiet() : new NativeES(url, init);
  } as unknown as typeof EventSource;
}
