import { useSyncExternalStore } from 'react';
import { getInboxSeen, postInboxSeen } from './api.ts';
import type { InboxItem, InboxProvider, InboxSeenState } from './inboxModel';

const LOCAL_KEY = 'canopy.inboxSeen';

const empty = (): InboxSeenState => ({ seeded: false, items: {}, hiddenLinearTeams: [], hiddenLinearProjects: [] });

let state: InboxSeenState | null = null;
let loaded = false;
let loadPromise: Promise<void> | null = null;
const subs = new Set<() => void>();
const notify = () => { subs.forEach((f) => f()); };

const readLocal = (): InboxSeenState => {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (!raw) return empty();
    const o = JSON.parse(raw) as InboxSeenState;
    return {
      seeded: o.seeded === true,
      items: o.items && typeof o.items === 'object' ? o.items : {},
      hiddenLinearTeams: Array.isArray(o.hiddenLinearTeams) ? o.hiddenLinearTeams : [],
      hiddenLinearProjects: Array.isArray(o.hiddenLinearProjects) ? o.hiddenLinearProjects : [],
    };
  } catch {
    return empty();
  }
};

const writeLocal = (s: InboxSeenState) => {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(s)); } catch { /* quota */ }
};

const adopt = (s: InboxSeenState) => { state = s; notify(); };

async function ensureLoaded(): Promise<void> {
  if (loaded) return;
  if (loadPromise) return loadPromise;
  loadPromise = getInboxSeen()
    .then((s) => { adopt(s); loaded = true; })
    .catch(() => { adopt(readLocal()); loaded = true; })
    .finally(() => { loadPromise = null; });
  return loadPromise;
}

// Commits run one at a time, so an older reply cannot replace a newer one.
let committing: Promise<void> = Promise.resolve();
const commit = (body: SeenBody): Promise<void> =>
  (committing = committing.catch(() => {}).then(() => commitNow(body)));

type SeenBody = Parameters<typeof postInboxSeen>[0];
// Writes saved only locally during an outage, sent along with the next POST.
let unsynced: SeenBody | null = null;
const joinMaps = (a?: Record<string, number>, b?: Record<string, number>) => (a || b ? { ...a, ...b } : undefined);
const joinBodies = (a: SeenBody, b: SeenBody): SeenBody => ({ ...a, ...b, seed: joinMaps(a.seed, b.seed), seen: joinMaps(a.seen, b.seen) });

async function commitNow(body: SeenBody): Promise<void> {
  await ensureLoaded();
  const send = unsynced ? joinBodies(unsynced, body) : body;
  try {
    adopt(await postInboxSeen(send));
    unsynced = null;
  } catch {
    unsynced = send;
    const next = applyLocal(state!, body);
    adopt(next);
    writeLocal(next);
  }
}

function applyLocal(cur: InboxSeenState, body: Parameters<typeof postInboxSeen>[0]): InboxSeenState {
  let { seeded, items, hiddenLinearTeams, hiddenLinearProjects } = cur;
  const merge = (map?: Record<string, number>) => {
    if (!map) return;
    for (const [k, v] of Object.entries(map)) items = { ...items, [k]: Math.max(items[k] ?? 0, v) };
  };
  if (body.seed && !seeded) {
    merge(body.seed);
    seeded = true;
  }
  if (body.seen) merge(body.seen);
  if (body.hiddenLinearTeams) hiddenLinearTeams = body.hiddenLinearTeams;
  if (body.hiddenLinearProjects) hiddenLinearProjects = body.hiddenLinearProjects;
  return { seeded, items, hiddenLinearTeams, hiddenLinearProjects };
}

export const inboxKey = (item: Pick<InboxItem, 'provider' | 'id'>) => `${item.provider}:${item.id}`;

export const isInboxItemUnseen = (seen: InboxSeenState | null, item: Pick<InboxItem, 'provider' | 'id' | 'updatedAt'>): boolean => {
  if (!seen?.seeded) return false;
  const stamp = seen.items[inboxKey(item)];
  return stamp == null || (Date.parse(item.updatedAt) || 0) > stamp;
};

export const unseenInboxItems = (seen: InboxSeenState | null, items: InboxItem[]) =>
  items.filter((i) => isInboxItemUnseen(seen, i));

export function useInboxSeen(): InboxSeenState | null {
  return useSyncExternalStore(
    (f) => { subs.add(f); void ensureLoaded(); return () => { subs.delete(f); }; },
    () => state,
    () => state,
  );
}

const stampMs = (item: Pick<InboxItem, 'updatedAt'>) => Date.parse(item.updatedAt) || 0;

// Seeds run one at a time, so a second caller sees the first one's result instead of losing its providers.
let seeding: Promise<void> = Promise.resolve();
export const seedInboxSeen = (items: InboxItem[], providers?: Iterable<string>): Promise<void> =>
  (seeding = seeding.catch(() => {}).then(() => seed(items, providers)));

async function seed(items: InboxItem[], providers?: Iterable<string>): Promise<void> {
  const provs = [...(providers ?? [...new Set(items.map((i) => i.provider))])] as InboxProvider[];
  if (!provs.length && !items.length) return;
  await ensureLoaded();
  const now = Date.now();
  const build = (ps: InboxProvider[]) => {
    const map: Record<string, number> = {};
    for (const item of items) if (ps.includes(item.provider)) map[inboxKey(item)] = stampMs(item);
    for (const p of ps) map[`${p}:`] = now;
    return map;
  };
  let body: Parameters<typeof postInboxSeen>[0] | undefined;
  const s = state!;
  if (!s.seeded) {
    const map = build(provs);
    if (Object.keys(map).length) body = { seed: map };
  } else {
    // Any key with the provider's prefix counts, so state saved before the `provider:` marker existed still holds.
    const known = new Set(Object.keys(s.items).map((k) => k.slice(0, k.indexOf(':'))));
    const fresh = provs.filter((p) => !known.has(p));
    if (fresh.length) body = { seen: build(fresh) };
  }
  if (body) await commit(body);
}

export async function markInboxSeen(items: InboxItem[]): Promise<void> {
  if (!items.length) return;
  await ensureLoaded();
  const seen: Record<string, number> = {};
  for (const item of items) {
    const k = inboxKey(item);
    seen[k] = Math.max(state!.items[k] ?? 0, stampMs(item));
  }
  await commit({ seen });
}

export async function setHiddenLinear(patch: { teams?: string[]; projects?: string[] }): Promise<void> {
  const body: Parameters<typeof postInboxSeen>[0] = {};
  if (patch.teams) body.hiddenLinearTeams = patch.teams;
  if (patch.projects) body.hiddenLinearProjects = patch.projects;
  if (!body.hiddenLinearTeams && !body.hiddenLinearProjects) return;
  await commit(body);
}

export function resetInboxSeen(): void {
  state = null;
  loaded = false;
  loadPromise = null;
  seeding = Promise.resolve();
  committing = Promise.resolve();
  unsynced = null;
}
