// In-memory fake session server for ?mock=1. Emits the real server wire protocol (server/claudeAdapter.mjs, sessions.mjs, ws.mjs).
import type { CreateSessionBody, LiveSessionInfo, PermissionMode } from '../api';

type ServerStatus = 'starting' | 'running' | 'waiting' | 'idle' | 'stopped' | 'error';

interface Sess {
  info: LiveSessionInfo;
  status: ServerStatus;
  busy: boolean;
  events: Record<string, unknown>[];
  sockets: Set<MockWs>;
  timers: number[];
  turns: number;
  pending: { requestId: string } | null;
  seq: number;
  evSeq: number;
}
type Listener = (ev: any) => void;
type MockWs = {
  deliver(data: string): void;
  readyState: number; onopen: Listener | null; onmessage: Listener | null; onclose: Listener | null; onerror: Listener | null;
  send(d: unknown): void; close(): void;
  addEventListener(t: string, f: Listener): void; removeEventListener(t: string, f: Listener): void;
};

const sessions = new Map<string, Sess>();
const now = () => new Date().toISOString();
let counter = 0;

function make(id: string, cwd: string, model: string | null, mode: PermissionMode | null, title: string | null, status: ServerStatus): Sess {
  const s: Sess = {
    info: { id, cwd, host: 'DESKTOP-1', model, mode, title, renamed: false, status: 'idle', archived: false, created: now(), updated: now(), claudeSessionId: `claude-${id}` },
    status, busy: false,
    events: [], sockets: new Set(), timers: [], turns: 0, pending: null, seq: 0, evSeq: 0,
  };
  sessions.set(id, s);
  return s;
}

const lastUser = (s: Sess) => String([...s.events].reverse().find((e) => e.type === 'user')?.text ?? '');

function emit(s: Sess, ev: Record<string, unknown>) {
  const e = { seq: ++s.evSeq, ts: now(), ...ev };
  s.events.push(e);
  s.info.updated = e.ts;
  const data = JSON.stringify({ type: 'event', event: e });
  s.sockets.forEach((w) => w.deliver(data));
}
function setStatus(s: Sess, status: ServerStatus, busy: boolean) {
  s.status = status;
  s.busy = busy;
  emit(s, { type: 'status', status, busy });
}
function later(s: Sess, ms: number, fn: () => void) {
  s.timers.push(window.setTimeout(fn, ms));
}
function clearTimers(s: Sess) { s.timers.forEach(clearTimeout); s.timers = []; }
function get(id: string): Sess {
  const s = sessions.get(id);
  if (!s) throw new Error(`No such session ${id}`);
  return s;
}

function seed() {
  const s = make('demo', 'C:/Users/sam/code/canopy', 'claude-opus-5-5', 'default', 'Demo live session', 'idle');
  const t = (n: number) => new Date(Date.now() - (10 - n) * 60000).toISOString();
  const evs: Record<string, unknown>[] = [
    { type: 'init', ts: t(0), claudeSessionId: 'claude-demo', model: 'claude-opus-5-5' },
    { type: 'user', ts: t(1), text: 'What does the server entry point do?' },
    { type: 'message_start', ts: t(2), messageId: 'seed_m1' },
    { type: 'assistant_text', ts: t(2), messageId: 'seed_m1', text: 'Let me read the entry file.' },
    { type: 'tool_use', ts: t(3), messageId: 'seed_m1', id: 'seed_t1', name: 'Read', input: { file_path: 'server/index.js' } },
    { type: 'tool_result', ts: t(4), toolUseId: 'seed_t1', content: 'const http = require("http");\n// ...', isError: false },
    { type: 'message_start', ts: t(5), messageId: 'seed_m2' },
    { type: 'assistant_text', ts: t(5), messageId: 'seed_m2', text: 'It starts an HTTP server and wires the hook routes.' },
    { type: 'result', ts: t(6), subtype: 'success', isError: false, text: 'It starts an HTTP server and wires the hook routes.', costUsd: 0.02, durationMs: 4200, numTurns: 2, claudeSessionId: 'claude-demo' },
    { type: 'status', ts: t(6), status: 'idle', busy: false },
    { type: 'handoff', ts: t(7), from: { model: 'claude-opus-5-5' }, to: { model: 'gpt-6.1-sol' }, brief: 'You are taking over a chat that Opus 5.5 was working on.\n\n--- Conversation ---\nUser:\nWhat does the server entry point do?' },
  ];
  s.events = evs.map((e, i) => ({ seq: i + 1, ...e }));
  s.evSeq = s.events.length;
}
seed();

function runTurn(s: Sess) {
  s.turns++;
  const turn = s.turns;
  const started = Date.now();
  const tid = `t${++s.seq}`;
  const mid = `m${turn}`;
  clearTimers(s);
  let at = 200;
  const step = (ms: number, fn: () => void) => { at += ms; later(s, at, fn); };
  step(0, () => {
    setStatus(s, 'running', true);
    emit(s, { type: 'init', model: s.info.model ?? 'claude-opus-5-5', claudeSessionId: s.info.claudeSessionId });
    emit(s, { type: 'message_start', messageId: mid });
  });
  const words = ['Looking', 'at the', 'project', 'files now,', 'checking the', 'build setup', 'and the', 'tests before', 'I answer.', 'Almost done.'];
  const n = 6 + (turn % 5);
  let full = '';
  for (let i = 0; i < n; i++) {
    const w = words[i % words.length] + ' ';
    full += w;
    step(150, () => emit(s, { type: 'text_delta', text: w }));
  }
  step(0, () => emit(s, { type: 'assistant_text', messageId: mid, text: full.trim() }));
  step(200, () => emit(s, { type: 'tool_use', messageId: mid, id: `${tid}_bash`, name: 'Bash', input: { command: 'npm test' } }));
  step(600, () => emit(s, { type: 'tool_result', toolUseId: `${tid}_bash`, content: 'tests 12\npass 12\nfail 0', isError: false }));
  const finish = (text: string) => {
    const m2 = `${mid}b`;
    emit(s, { type: 'message_start', messageId: m2 });
    emit(s, { type: 'assistant_text', messageId: m2, text });
    emit(s, { type: 'result', subtype: 'success', isError: false, text, costUsd: 0.01, durationMs: Date.now() - started, numTurns: 1, claudeSessionId: s.info.claudeSessionId });
    setStatus(s, 'idle', false);
  };
  if (turn % 2 === 0) {
    step(300, () => {
      const requestId = `${tid}_perm`;
      s.pending = { requestId };
      const ask = /question/i.test(lastUser(s));
      const name = ask ? 'AskUserQuestion' : 'Edit';
      const input = ask
        ? { questions: [{ question: 'Which approach should I take?', header: 'Approach', multiSelect: false, options: [{ label: 'Patch in place', description: 'Smallest diff, same structure.' }, { label: 'Extract a helper', description: 'One shared function, three call sites.' }] }] }
        : { file_path: 'web/src/x.ts' };
      emit(s, { type: 'tool_use', messageId: mid, id: `${tid}_edit`, name, input });
      emit(s, { type: 'permission_request', requestId, toolName: name, input, toolUseId: `${tid}_edit` });
      setStatus(s, 'waiting', true);
    });
  } else {
    step(300, () => finish('All tests pass. Nothing else to change.'));
  }
}

function continueAfterPermission(s: Sess, allow: boolean, message?: string, requestId = '') {
  const toolUseId = requestId.replace(/_perm$/, '_edit');
  const id = `p${++s.seq}`;
  setStatus(s, 'running', true);
  const started = Date.now();
  if (allow) {
    later(s, 700, () => emit(s, { type: 'tool_result', toolUseId, content: 'File updated.', isError: false }));
  }
  later(s, allow ? 1000 : 300, () => {
    const text = allow ? 'Edit applied. Done.' : `The Edit was denied${message ? `: ${message}` : ''}.`;
    const m = `${id}m`;
    emit(s, { type: 'message_start', messageId: m });
    emit(s, { type: 'assistant_text', messageId: m, text });
    emit(s, { type: 'result', subtype: 'success', isError: false, text, costUsd: 0.01, durationMs: Date.now() - started, numTurns: 1, claudeSessionId: s.info.claudeSessionId });
    setStatus(s, 'idle', false);
  });
}

export async function mockCreate(b: CreateSessionBody): Promise<{ id: string }> {
  const id = `mock-${++counter}`;
  const s = make(id, b.cwd, b.model ?? 'claude-opus-5-5', b.mode ?? 'default', b.title ?? null, 'starting');
  const attachments = (b.attachments ?? []).map((aid, i) => ({ id: aid, name: `file-${i + 1}.txt`, mime: 'text/plain', size: 12, kind: 'file' as const }));
  emit(s, { type: 'user', text: b.prompt, ...(attachments.length ? { attachments } : {}) });
  runTurn(s);
  return { id };
}
export async function mockSend(id: string, body: { text: string; attachments?: string[] }): Promise<void> {
  const s = get(id);
  const attachments = (body.attachments ?? []).map((aid, i) => ({ id: aid, name: `file-${i + 1}.txt`, mime: 'text/plain', size: 12, kind: 'file' as const }));
  emit(s, { type: 'user', text: body.text, ...(attachments.length ? { attachments } : {}) });
  runTurn(s);
}
export async function mockPermission(id: string, requestId: string, allow: boolean, message?: string): Promise<void> {
  const s = get(id);
  if (s.pending?.requestId !== requestId) return;
  s.pending = null;
  emit(s, { type: 'permission_response', requestId, allow });
  continueAfterPermission(s, allow, message, requestId);
}
export async function mockStop(id: string): Promise<void> {
  const s = get(id);
  clearTimers(s);
  s.pending = null;
  emit(s, { type: 'result', subtype: 'error_during_execution', isError: true, text: 'Stopped' });
  setStatus(s, 'idle', false);
}
export async function mockArchive(id: string): Promise<void> { get(id).info.archived = true; }
export async function mockUnarchive(id: string): Promise<void> { get(id).info.archived = false; }
export async function mockUpdate(id: string, p: { title?: string; model?: string; mode?: PermissionMode }): Promise<void> {
  const s = get(id);
  if (p.title !== undefined) { s.info.title = p.title; emit(s, { type: 'title', title: p.title }); }
  if (p.model !== undefined) s.info.model = p.model;
  if (p.mode !== undefined) s.info.mode = p.mode;
}
/** Server meta shape (sessions.mjs view()). */
function meta(s: Sess) {
  const i = s.info;
  return {
    id: i.id, cwd: i.cwd, model: i.model, mode: i.mode, title: i.title, claudeSessionId: i.claudeSessionId,
    status: s.status, created: i.created, last: i.updated, archived: i.archived, note: null,
    busy: s.busy, queued: 0, pending: s.pending ? [{ requestId: s.pending.requestId }] : [],
  };
}
export function mockList() { return { sessions: [...sessions.values()].map(meta) }; }

export function mockSocket(id: string): WebSocket {
  const s = get(id);
  const ls: Record<string, Set<Listener>> = { open: new Set(), message: new Set(), close: new Set(), error: new Set() };
  const deliver = (data: string) => { const m = { data }; ws.onmessage?.(m); ls.message.forEach((f) => f(m)); };
  const ws: MockWs & { deliver: typeof deliver } = {
    readyState: 0, onopen: null, onmessage: null, onclose: null, onerror: null, deliver,
    send() {},
    close() {
      if (ws.readyState === 3) return;
      ws.readyState = 3;
      s.sockets.delete(ws);
      const ev = { type: 'close', code: 1000 };
      ws.onclose?.(ev); ls.close.forEach((f) => f(ev));
    },
    addEventListener(t, f) { ls[t]?.add(f); },
    removeEventListener(t, f) { ls[t]?.delete(f); },
  };
  window.setTimeout(() => {
    if (ws.readyState !== 0) return;
    ws.readyState = 1;
    const ev = { type: 'open' };
    ws.onopen?.(ev); ls.open.forEach((f) => f(ev));
    deliver(JSON.stringify({ type: 'replay', events: s.events }));
    s.sockets.add(ws);
  }, 30);
  return ws as unknown as WebSocket;
}
