import { useMemo, useRef } from 'react';
import { setInfraParams, useInfraParams } from '../infra/route';
import { neighborsOf, type GraphModel } from './model';

export type NavVariant = 'a' | 'b';
export type Depth = 1 | 2 | 3;
export interface NavState { variant: NavVariant; note: number | null; local: boolean; depth: Depth; hide: Set<string>; day: string | null; q: string; zoom: [number, number, number] | null;
  /** Needs-attention lens (glens=attn). */
  attn: boolean }
export interface GraphNav {
  nav: NavState;
  /** Breadcrumb, oldest first, at most 5, last = nav.note. */
  trail: number[];
  canBack: boolean; canForward: boolean;
  select(i: number | null): void;
  back(): void; forward(): void;
  setDepth(d: Depth): void;
  toggleLocal(): void;
  setDay(d: string | null): void;
  setQ(q: string): void;
  setZoom(z: [number, number, number]): void;
  toggleAttn(): void;
}

/** Hottest note: most activity in the last 14 days, then most links. */
export function hottest(m: GraphModel): number {
  let best = -1;
  for (let i = 0; i < m.nodes.length; i++) {
    if (best < 0 || m.n14[i] > m.n14[best] || (m.n14[i] === m.n14[best] && m.degree[i] > m.degree[best])) best = i;
  }
  return best;
}

const pathIndexes = new WeakMap<GraphModel, Map<string, number>>();
function indexOfPath(m: GraphModel, path: string): number | undefined {
  let ix = pathIndexes.get(m);
  if (!ix) { ix = new Map(m.nodes.map((n, i) => [n.path, i])); pathIndexes.set(m, ix); }
  return ix.get(path);
}

export function readNav(p: URLSearchParams, m: GraphModel): NavState {
  const variant: NavVariant = p.get('nav') === 'a' ? 'a' : 'b';
  const gnote = p.get('gnote');
  let note = gnote ? indexOfPath(m, gnote) ?? null : null;
  if (note == null && variant === 'a' && m.nodes.length) note = hottest(m);
  const gd = p.get('gdepth');
  const dn = Number(gd);
  const depth: Depth = dn === 2 || dn === 3 ? dn : 1;
  const local = gd == null || gd === '' ? variant === 'a' : gd !== '0' && (dn === 1 || dn === 2 || dn === 3);
  const z = (p.get('gz') ?? '').split(',').map(Number);
  const zoom = z.length === 3 && z.every(Number.isFinite) ? (z as [number, number, number]) : null;
  return {
    variant, note, local, depth,
    hide: new Set((p.get('ghide') ?? '').split(',').filter(Boolean)),
    day: p.get('gday') || null, q: p.get('gq') ?? '', zoom,
    attn: p.get('glens') === 'attn',
  };
}

/** Hops + 1 for every note within `depth` links of i (links in either direction); 0 = not reached. */
export function neighborhood(m: GraphModel, i: number, depth: Depth): Uint8Array {
  const seen = new Uint8Array(m.nodes.length);
  seen[i] = 1;
  let frontier = [i];
  for (let h = 1; h <= depth && frontier.length; h++) {
    const next: number[] = [];
    for (const u of frontier) for (const v of neighborsOf(m, u)) if (!seen[v]) { seen[v] = h + 1; next.push(v); }
    frontier = next;
  }
  return seen;
}

/** 1 = drawn, 0 = not. Null when nothing filters. The selected note always stays visible. */
export function visibleMask(m: GraphModel, nav: NavState): Uint8Array | null {
  const local = nav.local && nav.note != null;
  if (!nav.hide.size && !nav.day && !local) return null;
  const n = m.nodes.length;
  const mask = new Uint8Array(n).fill(1);
  if (nav.hide.size) for (let i = 0; i < n; i++) if (nav.hide.has(m.nodes[i].kind)) mask[i] = 0;
  if (nav.day) {
    const keep = new Set(m.dayNodes[nav.day] ?? []);
    for (let i = 0; i < n; i++) if (!keep.has(i)) mask[i] = 0;
  }
  if (local) {
    const hood = neighborhood(m, nav.note!, nav.depth);
    for (let i = 0; i < n; i++) if (!hood[i]) mask[i] = 0;
  }
  if (nav.note != null) mask[nav.note] = 1;
  return mask;
}

/** The mask with the attention lens applied: only flagged notes stay. Null when neither narrows. */
export function lensMask(m: GraphModel, mask: Uint8Array | null, nav: NavState): Uint8Array | null {
  if (!nav.attn) return mask;
  const out = new Uint8Array(m.nodes.length);
  // The lens shows every flagged note, local graph or not, plus the selected note.
  for (const i of m.attnList) out[i] = 1;
  if (nav.note != null) out[nav.note] = 1;
  return out;
}

const OTHER_MIN = 5;

/** One chip per kind with at least OTHER_MIN notes; the rest fold into "other", which carries all their kinds. Each is [label, total, kinds, visible under mask]. */
export function kindCounts(m: GraphModel, mask: Uint8Array | null = null): [label: string, total: number, kinds: string[], visible: number][] {
  const c = new Map<string, number>();
  const v = new Map<string, number>();
  m.nodes.forEach((n, i) => {
    c.set(n.kind, (c.get(n.kind) ?? 0) + 1);
    if (!mask || mask[i]) v.set(n.kind, (v.get(n.kind) ?? 0) + 1);
  });
  const row = (label: string, kinds: string[]): [string, number, string[], number] => [label, kinds.reduce((t, k) => t + c.get(k)!, 0), kinds, kinds.reduce((t, k) => t + (v.get(k) ?? 0), 0)];
  const big = [...c].filter(([, n]) => n >= OTHER_MIN).sort((a, b) => b[1] - a[1]).map(([k]) => row(k, [k]));
  const small = [...c].filter(([, n]) => n < OTHER_MIN).map(([k]) => k);
  return small.length ? [...big, row('other', small)] : big;
}

export const obsidianUri = (vault: string, path: string) =>
  `obsidian://open?vault=${encodeURIComponent(vault)}&file=${encodeURIComponent(path.replace(/\.md$/i, ''))}`;

/** Title prefix, title contains, path prefix, path contains; ties keep note order. */
export function searchNotes(m: GraphModel, q: string, limit: number): number[] {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  const hits: [number, number][] = [];
  m.nodes.forEach((node, i) => {
    const t = node.title.toLowerCase(), p = node.path.toLowerCase();
    const tier = t.startsWith(s) ? 0 : t.includes(s) ? 1 : p.startsWith(s) ? 2 : p.includes(s) ? 3 : -1;
    if (tier >= 0) hits.push([tier, i]);
  });
  return hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, limit).map((h) => h[1]);
}

export function useGraphNav(m: GraphModel): GraphNav {
  const params = useInfraParams();
  const nav = useMemo(() => readNav(params, m), [params, m]);
  // Visited notes, so the breadcrumb and back/forward flags survive without copying URL state.
  const visits = useRef<{ model: GraphModel; stack: (number | null)[]; pos: number }>({ model: m, stack: [], pos: -1 });
  const v = visits.current;
  if (v.model !== m) { v.model = m; v.stack = []; v.pos = -1; }
  if (v.stack[v.pos] !== nav.note) {
    if (v.pos > 0 && v.stack[v.pos - 1] === nav.note) v.pos--;
    else if (v.pos + 1 < v.stack.length && v.stack[v.pos + 1] === nav.note) v.pos++;
    else { v.stack.length = v.pos + 1; v.stack.push(nav.note); v.pos++; }
  }
  const trail = v.stack.slice(0, v.pos + 1).filter((i): i is number => i != null).slice(-5);
  const canBack = v.pos > 0, canForward = v.pos + 1 < v.stack.length;
  return useMemo<GraphNav>(() => ({
    nav, trail, canBack, canForward,
    select: (i) => setInfraParams({ gnote: i == null ? null : m.nodes[i].path }, { push: true }),
    back: () => history.back(),
    forward: () => history.forward(),
    setDepth: (d) => setInfraParams({ gdepth: String(d) }, { push: true }),
    toggleLocal: () => setInfraParams({ gdepth: nav.local ? '0' : String(nav.depth) }, { push: true }),
    setDay: (d) => setInfraParams({ gday: d }, { push: true }),
    setQ: (q) => setInfraParams({ gq: q }, { push: false }),
    setZoom: (z) => setInfraParams({ gz: z.join(',') }, { push: false }),
    toggleAttn: () => setInfraParams({ glens: nav.attn ? null : 'attn' }, { push: false }),
  }), [nav, m, trail.join(','), canBack, canForward]); // eslint-disable-line react-hooks/exhaustive-deps
}
