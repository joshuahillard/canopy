import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import mockEvents from './mock/events.json';
import { emptyState, markStale, reduce } from './shared';
import type { HookEvent, State } from './shared';
import { listEvents } from './api';

type Event = HookEvent;

const STEP = 100;
const MOCK = new URLSearchParams(location.search).get('mock') === '1';
const MOCK_RATE = 4;
const LIVE_SLACK_MS = 1000;

type ServerStatus = 'loading' | 'live' | 'polling' | 'offline' | 'paused';
let serverStatus: ServerStatus = MOCK ? 'live' : 'loading';
const statusListeners = new Set<() => void>();
function setServerStatus(status: ServerStatus) {
  if (serverStatus === status) return;
  serverStatus = status;
  for (const listener of statusListeners) listener();
}
const subscribeStatus = (listener: () => void) => {
  statusListeners.add(listener);
  return () => { statusListeners.delete(listener); };
};
export function useServerStatus() {
  const [status, setStatus] = useState(serverStatus);
  useEffect(() => {
    const update = () => setStatus(serverStatus);
    const unsubscribe = subscribeStatus(update);
    update();
    return unsubscribe;
  }, []);
  return status;
}

const stamp = (e: HookEvent) => Date.parse((e as { ts?: string }).ts ?? '') || 0;

function mergeEvents(history: HookEvent[], arriving: HookEvent[]): HookEvent[] {
  const seen = new Set(history.map(e => JSON.stringify(e)));
  return [...history, ...arriving.filter(e => !seen.has(JSON.stringify(e)))].sort((a, b) => stamp(a) - stamp(b));
}

// Prefix reductions cached every STEP events so dragging reduces at most STEP events.
class Replay {
  events: HookEvent[] = [];
  times: number[] = [];
  private cache = new Map<number, State>([[0, emptyState()]]);

  constructor(events: HookEvent[]) {
    for (const e of events) this.add(e);
  }

  add(e: HookEvent) {
    const ts = stamp(e);
    if (this.times.length && ts < this.times[this.times.length - 1]) return;
    this.events.push(e);
    this.times.push(ts);
  }

  private count(t: number) {
    let lo = 0, hi = this.times.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.times[mid] <= t) lo = mid + 1; else hi = mid;
    }
    return lo;
  }

  private checkpoint(k: number): State {
    const hit = this.cache.get(k);
    if (hit) return hit;
    let j = k - 1;
    while (j > 0 && !this.cache.has(j)) j--;
    let s = this.cache.get(j)!;
    for (; j < k; j++) {
      for (let i = j * STEP; i < (j + 1) * STEP; i++) s = reduce(s, this.events[i]);
      this.cache.set(j + 1, s);
    }
    return s;
  }

  at(t: number): State {
    const n = this.count(t);
    const k = Math.floor(n / STEP);
    let s = this.checkpoint(k);
    for (let i = k * STEP; i < n; i++) s = reduce(s, this.events[i]);
    return markStale(s, new Date(t).toISOString());
  }
}

const midnight = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };

export function useLive() {
  const [liveState, setLiveState] = useState<State>(emptyState);
  const [connected, setConnected] = useState(MOCK);
  const [now, setNow] = useState(() => Date.now());
  const [scrubT, setScrubT] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(0);
  // The first server state has arrived (stream or history), so lists built from it are final.
  const [ready, setReady] = useState(MOCK);
  const replay = useRef<Replay | null>(null);
  const loading = useRef<Promise<void> | null>(null);
  const streamReady = useRef(false);
  const historyStatus = useRef<'loading' | 'ready' | 'error'>('loading');
  const cursor = useRef({ since: new Date(midnight() - 1).toISOString(), offset: '0' });
  const arriving = useRef<HookEvent[]>([]);
  const [evVer, setEvVer] = useState(0);
  const [mockCount, setMockCount] = useState(0);
  const mockShown = useRef(0);
  const [mockEnd, setMockEnd] = useState(() => stamp((mockEvents as HookEvent[])[0]));

  const loadEvents = useCallback((): Promise<void> => {
    if (MOCK || document.hidden) return Promise.resolve();
    if (loading.current) return loading.current;
    arriving.current = [];
    loading.current = (async () => {
      const events: HookEvent[] = [];
      let next = cursor.current;
      while (!document.hidden) {
        const page = await listEvents(next, {}, AbortSignal.timeout(15_000));
        events.push(...page.events);
        next = page.cursor;
        if (page.events.length < 2000) break;
      }
      replay.current = new Replay(mergeEvents(replay.current?.events ?? [], mergeEvents(events, arriving.current)));
      cursor.current = next;
      historyStatus.current = 'ready';
      if (!streamReady.current) { setLiveState(replay.current.at(Date.now())); setReady(true); }
      if (!document.hidden) setServerStatus(streamReady.current ? 'live' : 'polling');
      setLoaded(n => n + 1);
    })()
      .catch(() => {
        historyStatus.current = 'error';
        if (!document.hidden && !streamReady.current) setServerStatus('offline');
      })
      .finally(() => { loading.current = null; arriving.current = []; });
    return loading.current;
  }, []);

  useEffect(() => {
    if (MOCK) {
      replay.current = new Replay(mockEvents as HookEvent[]);
      setLoaded(1);
      const id = setInterval(() => {
        const ev = (mockEvents as HookEvent[])[mockShown.current++];
        if (!ev) return clearInterval(id);
        setLiveState((s) => reduce(s, ev));
        setMockEnd(stamp(ev));
        setMockCount(mockShown.current);
      }, 1000 / MOCK_RATE);
      return () => clearInterval(id);
    }

    const tick = setInterval(() => { if (!document.hidden) setNow(Date.now()); }, 10000);
    let es: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = 1000;
    let dead = false;

    const connect = () => {
      if (dead || document.hidden || es) return;
      void loadEvents();
      es = new EventSource('api/stream');
      es.onopen = () => {
        delay = 1000;
        streamReady.current = true;
        setConnected(true);
        setServerStatus('live');
      };
      es.addEventListener('state', (e) => {
        setLiveState(JSON.parse((e as MessageEvent).data));
        setReady(true);
        void loadEvents();
      });
      es.addEventListener('event', (e) => {
        const ev = JSON.parse((e as MessageEvent).data) as HookEvent;
        if (loading.current) arriving.current.push(ev);
        if (replay.current) { replay.current.add(ev); setEvVer((n) => n + 1); }
        setLiveState((s) => reduce(s, ev));
        setNow(Date.now());
      });
      es.onerror = () => {
        es?.close(); es = null;
        streamReady.current = false;
        setConnected(false);
        if (dead || document.hidden) return;
        setServerStatus(historyStatus.current === 'loading' ? 'loading' : historyStatus.current === 'error' ? 'offline' : 'polling');
        timer = setTimeout(connect, delay);
        delay = Math.min(delay * 2, 30000);
      };
    };

    const visibility = () => {
      clearTimeout(timer);
      if (document.hidden) {
        es?.close(); es = null;
        streamReady.current = false;
        setConnected(false);
        setServerStatus('paused');
      } else {
        setNow(Date.now());
        setServerStatus('loading');
        connect();
      }
    };
    document.addEventListener('visibilitychange', visibility);
    visibility();
    return () => { dead = true; clearInterval(tick); clearTimeout(timer); es?.close(); document.removeEventListener('visibilitychange', visibility); };
  }, [loadEvents]);

  const events = useMemo<Event[] | null>(
    () => (MOCK ? (mockEvents as Event[]).slice(0, mockCount) : replay.current ? (replay.current.events as Event[]).slice() : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [loaded, evVer, mockCount],
  );

  const range = useMemo<[number, number]>(() => {
    const end = MOCK ? mockEnd : now;
    const first = replay.current?.times[0];
    if (first) return [Math.min(first, end), end];
    const starts = Object.values(liveState.sessions)
      .map((s) => Date.parse(s.started))
      .filter((n) => n >= midnight());
    return [starts.length ? Math.min(...starts) : Math.min(midnight(), end), end];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, mockEnd, liveState, loaded]);

  const setT = useCallback((t: number) => {
    if (t >= range[1] - LIVE_SLACK_MS) { setScrubT(null); return; }
    if (!replay.current) void loadEvents();
    setScrubT(Math.max(range[0], t));
  }, [range, loadEvents]);

  const goLive = useCallback(() => setScrubT(null), []);

  const state = useMemo(
    () => (scrubT !== null && replay.current ? replay.current.at(scrubT) : liveState),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scrubT, liveState, loaded],
  );

  return { state, ready, connected, live: scrubT === null, range, t: scrubT ?? range[1], setT, goLive, events, fetchEvents: loadEvents };
}
