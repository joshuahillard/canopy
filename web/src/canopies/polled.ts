/** Poll helpers with no React or DOM in them, so node --test can run them. */

/** Hands out tokens; only the newest token is current. A response whose token is stale is dropped. */
export function latestToken() {
  let n = 0;
  return { next: () => ++n, isCurrent: (t: number) => t === n, invalidate: () => { n++; } };
}

export interface PollStore<T> {
  get: () => T | null;
  subscribe: (f: () => void) => () => void;
  reload: () => Promise<void>;
}

/** One shared poll. It runs while at least one subscriber is listening, and every subscriber reads the same data. */
export function createPollStore<T>(
  load: () => Promise<{ ok: boolean; data: T | null }>,
  every: number,
  env: { setInterval: (f: () => void, ms: number) => unknown; clearInterval: (t: unknown) => void; on?: (f: () => void) => () => void },
): PollStore<T> {
  let data: T | null = null;
  const subs = new Set<() => void>();
  const token = latestToken();
  let timer: unknown = null;
  let off: (() => void) | undefined;
  const reload = async () => {
    const t = token.next();
    const r = await load();
    if (!token.isCurrent(t) || !r.ok || !r.data) return;
    data = r.data;
    subs.forEach((f) => f());
  };
  return {
    get: () => data,
    reload,
    subscribe(f) {
      subs.add(f);
      if (subs.size === 1) {
        void reload();
        timer = env.setInterval(() => { void reload(); }, every);
        off = env.on?.(() => { void reload(); });
      }
      return () => {
        subs.delete(f);
        if (subs.size === 0) { env.clearInterval(timer); off?.(); off = undefined; }
      };
    },
  };
}
