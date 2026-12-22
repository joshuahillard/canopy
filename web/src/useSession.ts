import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { AttachmentMeta, HandoffSide, LiveSessionInfo, OutboundMessage, SessionEvent, SessionTokens } from './api';
import { answerPermission, listEvents, listSessions, listTitles, normalizeEvent, unwrapFrame, openSessionSocket, sendMessage, stopSession, sharedPollStore } from './api';
import type { HookEvent, Session } from './shared';
import { useChatMarks, withMarkTitles } from './qol/chatMarks';
import { readQueues, refused, saveQueue, writeQueue, type QueuedMessage } from './sessionQueue';
import { clearTranscriptStore, notifyTranscriptListeners, publishTranscript, subscribeTranscript, TRANSCRIPT_EMPTY, type Store } from './transcriptStore';

export { dropQueue } from './sessionQueue';
export { useSessionTranscript } from './transcriptStore';

export interface SessionHistory {
  loading: boolean;
  error: string | null;
  events: HookEvent[];
  firstAsk?: string;
  tools: Map<string, HookEvent>;
  texts: Map<string, string>;
}

const savedHistories = new Map<string, SessionHistory>();

export function useSessionHistory(session: Session | null, live: boolean): SessionHistory {
  const [history, setHistory] = useState<SessionHistory>({ loading: !!session, error: null, events: [], tools: new Map(), texts: new Map() });
  const key = session?.key;
  const host = session?.host;
  const id = session?.session_id;
  const liveRef = useRef(live);
  liveRef.current = live;
  const kick = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!key) return;
    savedHistories.set(key, history);
    notifyTranscriptListeners();
  }, [key, history]);
  useEffect(() => () => {
    if (key) savedHistories.delete(key);
    notifyTranscriptListeners();
  }, [key]);
  useEffect(() => {
    const enabled = !!id && new URLSearchParams(location.search).get('mock') !== '1';
    setHistory({ loading: enabled, error: null, events: [], tools: new Map(), texts: new Map() });
    if (!enabled) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cursor = { since: new Date(0).toISOString(), offset: '0' };
    let pending = false;
    const load = async () => {
      if (document.hidden || pending) return;
      pending = true;
      let full = false;
      let failed = false;
      try {
        const { events, cursor: next } = await listEvents(cursor, { session_id: id, host: host ?? '', agent_id: '' }, controller.signal);
        if (controller.signal.aborted) return;
        const relevant = events.filter(e => e.host === host && e.session_id === id && !e.agent_id);
        setHistory(previous => {
          if (!relevant.length && !previous.loading && !previous.error) return previous;
          const tools = new Map(previous.tools);
          const texts = new Map(previous.texts);
          let firstAsk = previous.firstAsk;
          for (const event of relevant) {
            if (!firstAsk && event.event === 'UserPromptSubmit' && event.prompt?.trim() && !event.prompt.trimStart().startsWith('<')) firstAsk = event.prompt;
            if (event.event === 'AssistantText' && event.text) texts.set(event.ts, event.text);
            if (event.tool_use_id) tools.set(event.tool_use_id, { ...tools.get(event.tool_use_id), ...event });
          }
          return { firstAsk, tools, texts, events: [...previous.events, ...relevant], loading: events.length === 2000, error: null };
        });
        cursor = next;
        full = events.length === 2000;
      } catch (error) {
        if (controller.signal.aborted) return;
        failed = true;
        setHistory(previous => ({ ...previous, loading: false, error: errMsg(error) }));
      } finally {
        pending = false;
        if ((liveRef.current || full || failed) && !controller.signal.aborted) timer = setTimeout(load, full ? 0 : 10_000);
      }
    };
    const visibility = () => { clearTimeout(timer); if (!document.hidden) void load(); };
    document.addEventListener('visibilitychange', visibility);
    kick.current = visibility;
    void load();
    return () => { kick.current = null; controller.abort(); clearTimeout(timer); document.removeEventListener('visibilitychange', visibility); };
  }, [key, host, id]);
  // A chat that starts working needs polling again; a poll already scheduled is replaced, not doubled.
  useEffect(() => { if (live) kick.current?.(); }, [live]);
  return history;
}

export type ChatItem =
  | { kind: 'user'; key: string; ts: string; text: string; attachments?: AttachmentMeta[] }
  | { kind: 'assistant'; key: string; ts: string; text: string; streaming: boolean }
  | { kind: 'tool'; key: string; ts: string; id: string; name: string; input: unknown; result: { content: string; isError: boolean } | null; permission?: ToolPermission }
  | { kind: 'result'; key: string; ts: string; isError: boolean; text?: string; costUsd?: number; durationMs?: number; tokens?: SessionTokens; model?: string; contextTokens?: number; contextWindow?: number }
  | { kind: 'error'; key: string; ts: string; message: string }
  | { kind: 'handoff'; key: string; ts: string; from: HandoffSide; to: HandoffSide; brief?: string };

export type ToolPermission = { requestId: string; toolName: string; input: unknown; reason?: string; state: 'pending' | 'allowed' | 'denied' | 'cancelled' };

/** Applies a permission event to the chat items in place: the request lands on its tool call, answers and withdrawals settle it. */
export function applyPermission(items: ChatItem[], ev: SessionEvent): void {
  const settle = (state: ToolPermission['state'], requestId?: string) => items.forEach((it, i) => {
    if (it.kind === 'tool' && it.permission?.state === 'pending' && (!requestId || it.permission.requestId === requestId)) items[i] = { ...it, permission: { ...it.permission, state } };
  });
  if (ev.type === 'permission') {
    const permission: ToolPermission = { requestId: ev.requestId, toolName: ev.toolName, input: ev.input, reason: ev.reason, state: 'pending' };
    const at = ev.toolUseId ? items.findIndex(it => it.kind === 'tool' && it.id === ev.toolUseId) : -1;
    const hit = items[at];
    if (hit?.kind === 'tool') items[at] = { ...hit, permission };
    else items.push({ kind: 'tool', key: `perm-${ev.requestId}`, ts: ev.ts, id: ev.toolUseId || ev.requestId, name: ev.toolName, input: ev.input, result: null, permission });
  } else if (ev.type === 'permission_answer') {
    items.forEach((it, i) => { if (it.kind === 'tool' && it.permission?.requestId === ev.requestId) items[i] = { ...it, permission: { ...it.permission, state: ev.allow ? 'allowed' : 'denied' } }; });
  } else if (ev.type === 'permission_cancel') settle('cancelled', ev.requestId);
  else if (ev.type === 'result' || ev.type === 'end') settle('cancelled');
}

/** The latest request still waiting on the user. */
export function pendingOf(items: ChatItem[]): PendingPermission | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === 'tool' && it.permission?.state === 'pending') return { requestId: it.permission.requestId, toolName: it.permission.toolName, input: it.permission.input, reason: it.permission.reason, ts: it.ts };
  }
  return null;
}

export interface PendingPermission { requestId: string; toolName: string; input: unknown; reason?: string; ts: string }

export interface SessionHandle {
  loading: boolean;
  hasEarlier: boolean;
  loadingEarlier: boolean;
  loadEarlier: () => Promise<void>;
  items: ChatItem[];
  connected: boolean;
  /** A turn is running: true from start or a send until result, error or end. */
  busy: boolean;
  /** Process ended (end event). The composer stays usable only if the server accepts sends after end. */
  ended: boolean;
  pending: PendingPermission | null;
  /** Messages typed while busy or not accepted by the server, sent one at a time whenever the chat is free. */
  queue: QueuedMessage[];
  error: string | null;
  send: (msg: string | OutboundMessage) => void;
  /** Puts the message into the running turn now; sends it as usual when idle. */
  steer: (msg: string | OutboundMessage) => void;
  answer: (allow: boolean, message?: string, requestId?: string, input?: unknown) => Promise<void>;
  stop: () => Promise<void>;
  /** Removes the queued message at index; given its text, only when it is still that message. */
  unqueue: (index: number, text?: string) => boolean;
}

export function useSavedSessionHistory(key: string) {
  return useSyncExternalStore(subscribeTranscript, () => savedHistories.get(key) ?? null);
}

const EMPTY: Store = TRANSCRIPT_EMPTY;
const INERT: SessionHandle = {
  ...EMPTY,
  send: () => {},
  steer: () => {},
  answer: async () => {},
  stop: async () => {},
  unqueue: () => false,
  loadEarlier: async () => {},
};

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// The send posted for each chat and not answered yet, resolving to whether the server took it. It outlives leaving the chat,
// so a chat opened again waits for that answer before it sends the next message.
const posting = new Map<string, Promise<boolean>>();
// The stop requested for each chat and not answered yet. A failed stop puts the queue back, so a chat opened again waits for it.
const stopping = new Map<string, Promise<void>>();
// Posts that failed and were restored while a Stop was pending: sent before the queue Stop kept, so they go back first.
const restoredDuringStop = new Map<string, QueuedMessage[]>();
// Stops per chat across visits, so a steer that fails after leaving knows whether Stop came since.
const stopCount = new Map<string, number>();
// The open view of each chat takes a failed steer from an earlier visit into its own queue.
const requeue = new Map<string, (msg: QueuedMessage) => void>();
const msgKey = (m: QueuedMessage) => `${m.text}\0${m.attachments.join(',')}`;
const putBack = (ahead: QueuedMessage[], kept: QueuedMessage[], rest: QueuedMessage[]) => {
  const left = [...rest];
  for (const t of ahead) { const i = left.findIndex((x) => msgKey(x) === msgKey(t)); if (i >= 0) left.splice(i, 1); }
  return [...ahead, ...kept, ...left];
};
const asOutbound = (raw: string | OutboundMessage): OutboundMessage => {
  if (typeof raw === 'string') return { text: raw.trim(), attachments: [] };
  const out: OutboundMessage = { text: raw.text.trim(), attachments: raw.attachments ?? [] };
  if (raw.attachmentMeta?.length) out.attachmentMeta = raw.attachmentMeta;
  return out;
};
const canPost = (m: OutboundMessage) => !!(m.text || m.attachments?.length);
const toQueued = (m: OutboundMessage): QueuedMessage => {
  const entry: QueuedMessage = { text: m.text, attachments: m.attachments ?? [] };
  if (m.attachmentMeta?.length) entry.attachmentMeta = m.attachmentMeta;
  return entry;
};

/** A worker's own messages and tool calls carry the dispatching tool's id; the main conversation leaves them out. */
const seqOf = (raw: unknown) => {
  const seq = (raw as { seq?: unknown } | null)?.seq;
  return typeof seq === 'number' ? seq : undefined;
};
const mainEvent = (raw: unknown) => (raw as { parentToolUseId?: unknown } | null)?.parentToolUseId ? null : normalizeEvent(raw);

export function useSession(id: string | null): SessionHandle {
  const store = useRef<Store>(EMPTY);
  const counter = useRef(0);
  const generation = useRef(0);
  // Optimistic user items not yet echoed by the server; after is the newest event seq when it was posted, so only a later echo confirms it.
  const optimistic = useRef<{ key: string; ts: string; text: string; attachments?: AttachmentMeta[]; attIds: string; after: number; echoed: boolean }[]>([]);
  const lastSeq = useRef(0);
  // Sends posted but not answered yet: the turn they start is not reported, so an older idle status must not clear busy.
  const inFlight = useRef(0);
  const retried = useRef(false);
  // messageId of the current streaming assistant item, if known.
  const streamMid = useRef<string | undefined>(undefined);
  const [snap, setSnap] = useState<Store>({ ...EMPTY, loading: !!id });
  const earlier = useRef<() => Promise<void>>(async () => {});

  const publish = useCallback(() => {
    const snapshot = { ...store.current };
    setSnap(snapshot);
    if (id) publishTranscript(id, snapshot);
  }, [id]);
  const nextKey = () => `i${++counter.current}`;

  // A message steered in mid-reply lands below the reply, which keeps streaming above it.
  const replyAt = (items: ChatItem[]) => {
    let at = items.length - 1;
    while (at > 0 && items[at].kind === 'user') at--;
    return at;
  };
  const stopStreaming = (items: ChatItem[]) => {
    const at = replyAt(items);
    const it = items[at];
    if (it && it.kind === 'assistant' && it.streaming) items[at] = { ...it, streaming: false };
  };

  /** Sends the oldest queued message once the chat is free and no earlier send is waiting for its answer. */
  const flush: (sid: string) => void = useCallback((sid: string) => {
    const st = store.current;
    if (st.busy || st.pending || inFlight.current || !st.queue.length) return;
    const [head, ...rest] = st.queue;
    writeQueue(st, sid, rest);
    const epoch = generation.current;
    const sent = { key: nextKey(), ts: new Date().toISOString(), text: head.text, attachments: head.attachmentMeta, attIds: head.attachments.join(','), after: lastSeq.current, echoed: false };
    optimistic.current.push(sent);
    st.items = [...st.items, { kind: 'user', key: sent.key, ts: sent.ts, text: head.text, ...(head.attachmentMeta?.length ? { attachments: head.attachmentMeta } : {}) }];
    st.busy = true;
    inFlight.current++;
    let dropped = false;
    const out: OutboundMessage = { text: head.text, attachments: head.attachments };
    if (head.attachmentMeta?.length) out.attachmentMeta = head.attachmentMeta;
    const posted = sendMessage(sid, out).then(() => true, (e) => {
      // The echo already showed the server took it; only the reply was lost.
      if (sent.echoed) return true;
      // Refused: dropped so it does not hold the messages after it. Otherwise back to the head of the saved queue,
      // even after leaving the chat, for the next try.
      dropped = refused(e);
      // The live queue is the truth while the chat is mounted (storage may be full); storage only after leaving it.
      const mounted = generation.current === epoch;
      const rest = mounted ? store.current.queue : readQueues()[sid] ?? [];
      const queue = dropped ? rest : [head, ...rest];
      saveQueue(sid, queue);
      if (!dropped && stopping.has(sid)) restoredDuringStop.set(sid, [...(restoredDuringStop.get(sid) ?? []), head]);
      if (mounted) {
        const cur = store.current;
        optimistic.current = optimistic.current.filter((o) => o !== sent);
        cur.items = cur.items.filter((it) => it.key !== sent.key);
        cur.queue = queue;
        cur.error = `Not sent: ${errMsg(e)}`;
        cur.busy = false;
      }
      return dropped;
    });
    posting.set(sid, posted);
    void posted.then((ok) => {
      if (posting.get(sid) === posted) posting.delete(sid);
      if (generation.current !== epoch) return;
      inFlight.current--;
      if (ok) { retried.current = false; if (!dropped) store.current.error = null; flush(sid); }
      else if (!retried.current) {
        // Put back after a timeout or 5xx on a quiet socket: nothing else would send it, so try once more shortly.
        retried.current = true;
        setTimeout(() => { if (generation.current === epoch) flush(sid); }, 2000);
      }
      publish();
    });
  }, [publish]);

  useEffect(() => {
    generation.current++;
    store.current = { ...EMPTY, loading: !!id, queue: id ? readQueues()[id] ?? [] : [] };
    optimistic.current = [];
    inFlight.current = 0;
    retried.current = false;
    lastSeq.current = 0;
    streamMid.current = undefined;
    setSnap(store.current);
    if (!id) return;
    const sid = id;
    publishTranscript(sid, store.current);
    const controller = new AbortController();
    let closed = false;
    let replaying = false;
    const back = (msg: QueuedMessage) => { writeQueue(store.current, sid, [msg, ...store.current.queue]); flush(sid); publish(); };
    requeue.set(sid, back);
    // A send from an earlier visit is still waiting: hold the queue until it is answered, then pick up a message it put back.
    const earlierPost = posting.get(sid);
    const earlierStop = stopping.get(sid);
    if (earlierPost || earlierStop) {
      inFlight.current++;
      void Promise.all([earlierPost ?? true, earlierStop]).then(([ok]) => {
        if (closed) return;
        inFlight.current--;
        store.current.queue = readQueues()[sid] ?? [];
        if (ok) flush(sid);
        publish();
      });
    }
    let ws: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = 1000;
    let observedModel: string | undefined;
    const results = new Set<string>();
    const received = new Map<number, unknown>();

    const apply = (ev: SessionEvent, seq = Infinity) => {
      const st = store.current;
      const items = st.items.slice();
      switch (ev.type) {
        case 'start':
          observedModel = ev.model;
          st.busy = true;
          st.ended = false;
          break;
        case 'user': {
          const evAtt = ev.attachments?.map((a) => a.id).join(',') ?? '';
          const o = optimistic.current;
          const at = o.findIndex((x) => x.text === ev.text && x.attIds === evAtt && seq > x.after);
          if (at >= 0) {
            o.splice(at, 1)[0].echoed = true;
            if (!replaying) break;
          }
          items.push({ kind: 'user', key: nextKey(), ts: ev.ts, text: ev.text, ...(ev.attachments?.length ? { attachments: ev.attachments } : {}) });
          break;
        }
        case 'text': {
          const at = replyAt(items);
          const last = items[at];
          const cur = last && last.kind === 'assistant' && last.streaming ? last : null;
          const sameMsg = !ev.messageId || !streamMid.current || streamMid.current === ev.messageId;
          if (cur && sameMsg) {
            items[at] = { ...cur, text: ev.delta ? cur.text + ev.text : ev.text, streaming: ev.delta };
            if (ev.messageId) streamMid.current = ev.messageId;
          } else {
            if (cur) stopStreaming(items);
            items.push({ kind: 'assistant', key: nextKey(), ts: ev.ts, text: ev.text, streaming: ev.delta });
            streamMid.current = ev.messageId ?? streamMid.current;
          }
          break;
        }
        case 'message_start':
          stopStreaming(items);
          streamMid.current = ev.messageId;
          break;
        case 'permission_cancel':
        case 'permission_answer':
          applyPermission(items, ev);
          st.pending = pendingOf(items);
          break;
        case 'status':
          // Only a plain idle can be the finished turn's stale status; an ended or failed chat applies even mid-send.
          if (inFlight.current && !ev.busy && ev.status !== 'ended' && ev.status !== 'error') break;
          st.busy = ev.busy;
          if (ev.status === 'idle' || ev.status === 'ended' || ev.status === 'error') st.busy = false;
          if (ev.status === 'ended') st.ended = true;
          break;
        case 'title':
          break;
        case 'tool_use':
          if (ev.id && items.some(item => item.kind === 'tool' && item.id === ev.id)) break;
          stopStreaming(items);
          items.push({ kind: 'tool', key: nextKey(), ts: ev.ts, id: ev.id, name: ev.name, input: ev.input, result: null });
          break;
        case 'tool_result':
          for (let i = items.length - 1; i >= 0; i--) {
            const it = items[i];
            if (it.kind === 'tool' && it.id === ev.toolUseId) {
              items[i] = { ...it, result: { content: ev.content, isError: ev.isError } };
              break;
            }
          }
          break;
        case 'permission':
          stopStreaming(items);
          applyPermission(items, ev);
          st.pending = pendingOf(items);
          st.busy = true;
          break;
        case 'result': {
          const signature = JSON.stringify(ev);
          if (results.has(signature)) return;
          results.add(signature);
          stopStreaming(items);
          items.push({ kind: 'result', key: nextKey(), ts: ev.ts, isError: ev.isError, text: ev.text, costUsd: ev.costUsd, durationMs: ev.durationMs, tokens: ev.tokens, contextTokens: ev.contextTokens, contextWindow: ev.contextWindow, model: ev.model ?? observedModel });
          st.busy = false;
          applyPermission(items, ev);
          st.pending = null;
          break;
        }
        case 'handoff':
          items.push({ kind: 'handoff', key: nextKey(), ts: ev.ts, from: ev.from, to: ev.to, brief: ev.brief });
          break;
        case 'error':
          stopStreaming(items);
          items.push({ kind: 'error', key: nextKey(), ts: ev.ts, message: ev.message });
          st.busy = false;
          break;
        case 'end':
          stopStreaming(items);
          st.ended = true;
          st.busy = false;
          applyPermission(items, ev);
          st.pending = null;
          break;
      }
      st.items = items;
    };

    const replayEvents = (events: unknown[]) => {
      observedModel = undefined;
      results.clear();
      streamMid.current = undefined;
      store.current = { ...store.current, items: [], pending: null, busy: false, ended: false, loading: false };
      replaying = true;
      for (const raw of events) {
        const ev = mainEvent(raw);
        if (ev) apply(ev, seqOf(raw));
      }
      replaying = false;
      // Sends the replay has no echo for yet keep their bubble and keep the turn they start running.
      const st = store.current;
      for (const o of optimistic.current) st.items.push({ kind: 'user', key: o.key, ts: o.ts, text: o.text, ...(o.attachments?.length ? { attachments: o.attachments } : {}) });
      if (inFlight.current) st.busy = true;
    };
    earlier.current = async () => {
      if (store.current.loadingEarlier) return;
      store.current.loadingEarlier = true;
      publish();
      try {
        const response = await fetch(`api/sessions/${encodeURIComponent(sid)}`, { signal: controller.signal });
        if (!response.ok) throw new Error(`History: ${response.status}`);
        const data = await response.json() as { transcript: { seq: number }[] };
        if (closed) return;
        const events = new Map(received);
        for (const event of data.transcript) { events.set(event.seq, event); received.set(event.seq, event); }
        replayEvents([...events].sort(([a], [b]) => a - b).map(([, event]) => event));
        store.current.hasEarlier = false;
        store.current.error = null;
      } catch (error) {
        if (!closed) store.current.error = errMsg(error);
      } finally {
        if (!closed) { store.current.loadingEarlier = false; publish(); }
      }
    };

    const connect = () => {
      if (closed) return;
      const sock = openSessionSocket(sid);
      ws = sock;
      sock.onopen = () => {
        if (closed) return;
        delay = 1000;
        store.current = { ...store.current, connected: true };
        publish();
      };
      sock.onmessage = (m) => {
        if (closed) return;
        let frame: unknown;
        try { frame = JSON.parse(String(m.data)); } catch { return; }
        const replay = (frame as { type?: string } | null)?.type === 'replay';
        const rawEvents = unwrapFrame(frame).filter((raw) => { const s = seqOf(raw); return replay || s === undefined || !received.has(s); });
        for (const raw of rawEvents) {
          const seq = seqOf(raw);
          if (seq === undefined) continue;
          received.set(seq, raw);
          if (seq > lastSeq.current) lastSeq.current = seq;
        }
        if (replay) {
          // Sequence numbers start at 1 with no gaps, so fewer events than the highest number means a range is missing.
          let top = 0;
          for (const n of received.keys()) if (n > top) top = n;
          const hasEarlier = received.size < top;
          replayEvents([...received].sort(([a], [b]) => a - b).map(([, event]) => event));
          store.current.hasEarlier = hasEarlier;
          // The turn's status event can be older than the replayed tail; the server says whether it is still running.
          const busy = (frame as { busy?: unknown }).busy;
          if (typeof busy === 'boolean') store.current.busy = busy || inFlight.current > 0;
        } else for (const raw of rawEvents) {
          const ev = mainEvent(raw);
          if (ev) apply(ev, seqOf(raw));
        }
        flush(sid);
        publish();
      };
      sock.onclose = () => {
        if (closed || ws !== sock) return;
        store.current.connected = false;
        publish();
        timer = setTimeout(connect, delay);
        delay = Math.min(delay * 2, 15000);
      };
      sock.onerror = () => { try { sock.close(); } catch { /* ignore */ } };
    };
    connect();

    return () => {
      generation.current++;
      closed = true;
      if (requeue.get(sid) === back) requeue.delete(sid);
      controller.abort();
      clearTranscriptStore(sid);
      if (timer) clearTimeout(timer);
      if (ws) {
        ws.onclose = null;
        ws.onmessage = null;
        ws.onopen = null;
        ws.onerror = null;
        try { ws.close(); } catch { /* ignore */ }
      }
    };
  }, [id, publish, flush]);

  const send = useCallback((raw: string | OutboundMessage) => {
    const msg = asOutbound(raw);
    if (!id || !canPost(msg)) return;
    writeQueue(store.current, id, [...store.current.queue, toQueued(msg)]);
    retried.current = false;
    flush(id);
    publish();
  }, [id, publish, flush]);

  const steer = useCallback((raw: string | OutboundMessage) => {
    const msg = asOutbound(raw);
    const st = store.current;
    if (!id || !canPost(msg)) return;
    if (!st.busy) return send(msg);
    const q = toQueued(msg);
    const sent = { key: nextKey(), ts: new Date().toISOString(), text: msg.text, attachments: msg.attachmentMeta, attIds: (msg.attachments ?? []).join(','), after: lastSeq.current, echoed: false };
    optimistic.current.push(sent);
    st.items = [...st.items, { kind: 'user', key: sent.key, ts: sent.ts, text: msg.text, ...(msg.attachmentMeta?.length ? { attachments: msg.attachmentMeta } : {}) }];
    const epoch = generation.current, stopped = stopCount.get(id) ?? 0;
    sendMessage(id, msg, true).catch((e) => {
      if (sent.echoed) return;
      if (generation.current !== epoch) {
        if ((stopCount.get(id) ?? 0) !== stopped) return;
        const back = requeue.get(id);
        if (back) back(q); else saveQueue(id, [q, ...(readQueues()[id] ?? [])]);
        return;
      }
      optimistic.current = optimistic.current.filter((o) => o !== sent);
      store.current.items = store.current.items.filter((it) => it.key !== sent.key);
      if ((stopCount.get(id) ?? 0) !== stopped) store.current.error = `Not sent: ${errMsg(e)}`;
      else {
        writeQueue(store.current, id, [q, ...store.current.queue]);
        store.current.error = `Not steered, queued instead: ${errMsg(e)}`;
        flush(id);
      }
      publish();
    });
    publish();
  }, [id, publish, send, flush]);

  const answer = useCallback(async (allow: boolean, message?: string, requestId = store.current.pending?.requestId, input?: unknown) => {
    const epoch = generation.current;
    if (!id || !requestId) return;
    try {
      await answerPermission(id, requestId, allow, message, input);
      if (generation.current !== epoch) return;
      const items = store.current.items.slice();
      applyPermission(items, { type: 'permission_answer', ts: new Date().toISOString(), requestId, allow });
      store.current.items = items;
      store.current.pending = pendingOf(items);
      store.current.error = null;
    } catch (e) {
      if (generation.current !== epoch) return;
      store.current.error = errMsg(e);
    }
    publish();
  }, [id, publish]);

  const stop = useCallback(async () => {
    const epoch = generation.current;
    if (!id) return;
    stopCount.set(id, (stopCount.get(id) ?? 0) + 1);
    // Cleared first so the end event Stop causes does not send them; put back if the stop fails.
    const kept = store.current.queue;
    writeQueue(store.current, id, []);
    // Settles after an unmounted chat's queue is back in storage, so a chat opened meanwhile reads it afterward.
    let ahead: QueuedMessage[] = [];
    const stopped = stopSession(id).then(() => null, (e: unknown) => ({ e })).then((failure) => {
      ahead = restoredDuringStop.get(id) ?? [];
      restoredDuringStop.delete(id);
      if (failure && generation.current !== epoch) saveQueue(id, putBack(ahead, kept, readQueues()[id] ?? []));
      return failure;
    });
    const settled = stopped.then(() => {});
    stopping.set(id, settled);
    const failure = await stopped;
    if (stopping.get(id) === settled) stopping.delete(id);
    if (generation.current !== epoch) return;
    if (failure) {
      writeQueue(store.current, id, putBack(ahead, kept, store.current.queue));
      store.current.error = errMsg(failure.e);
    } else store.current.error = null;
    publish();
  }, [id, publish]);

  const unqueue = useCallback((i: number, text?: string) => {
    if (!id || (text !== undefined && store.current.queue[i]?.text !== text)) return false;
    writeQueue(store.current, id, store.current.queue.filter((_, j) => j !== i));
    publish();
    return true;
  }, [id, publish]);

  if (!id) return INERT;
  return { ...snap, send, steer, answer, stop, unqueue, loadEarlier: () => earlier.current() };
}

const liveSessionsStore = sharedPollStore('api/sessions', 5000, listSessions);
const titlesStore = sharedPollStore('api/titles', 30_000, listTitles);
const NO_SESSIONS: LiveSessionInfo[] = [];
const NO_TITLES: Record<string, string> = {};

/** All consumers share one five-second session poll. */
export function useLiveSessions(): { sessions: LiveSessionInfo[]; refresh: () => void } {
  const sessions = useSyncExternalStore(liveSessionsStore.subscribe, liveSessionsStore.getSnapshot);
  return { sessions: sessions ?? NO_SESSIONS, refresh: liveSessionsStore.refresh };
}

export function useTitles(): Record<string, string> {
  const titles = useSyncExternalStore(titlesStore.subscribe, titlesStore.getSnapshot) ?? NO_TITLES;
  const marks = useChatMarks();
  return useMemo(() => withMarkTitles(titles, marks), [titles, marks]);
}

const subscribeList = (listener: () => void) => {
  const offSessions = liveSessionsStore.subscribe(listener), offTitles = titlesStore.subscribe(listener);
  return () => { offSessions(); offTitles(); };
};
/** True once the first session list and titles requests have finished, so a chat list drawn from them does not reshuffle a moment later. */
export const useListSettled = () => useSyncExternalStore(subscribeList, () => liveSessionsStore.settled() && titlesStore.settled());
