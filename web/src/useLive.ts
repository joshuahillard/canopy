import { useEffect, useState } from 'react';
import mockEvents from './mock/events.json';
import { emptyState, reduce } from './shared';
import type { HookEvent, State } from './shared';

export function useLive(mock: boolean, rate: number) {
  const [state, setState] = useState<State>(emptyState);
  const [connected, setConnected] = useState(mock);

  useEffect(() => {
    if (mock) {
      let i = 0;
      const id = setInterval(() => {
        const ev = (mockEvents as HookEvent[])[i++];
        if (!ev) return clearInterval(id);
        setState((s) => reduce(s, { ...ev, ts: new Date().toISOString() }));
      }, 1000 / rate);
      return () => clearInterval(id);
    }

    let es: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = 1000;
    let dead = false;

    const connect = () => {
      es = new EventSource('api/stream');
      es.onopen = () => { delay = 1000; setConnected(true); };
      es.addEventListener('state', (e) => setState(JSON.parse((e as MessageEvent).data)));
      es.addEventListener('event', (e) => setState((s) => reduce(s, JSON.parse((e as MessageEvent).data))));
      es.onerror = () => {
        es?.close(); setConnected(false);
        if (dead) return;
        timer = setTimeout(connect, delay);
        delay = Math.min(delay * 2, 30000);
      };
    };

    fetch('api/state').then((r) => r.json()).then(setState).catch(() => {});
    connect();
    return () => { dead = true; clearTimeout(timer); es?.close(); };
  }, [mock, rate]);

  return { state, connected };
}
