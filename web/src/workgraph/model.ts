import type { Session } from '../../../shared/types';

/** Shape of GET /api/workgraph/graph. Only the fields the canvas reads are typed. */
export interface GraphPayload {
  kinds: string[];
  nodes: [path: string, kindIdx: number, title: string][];
  links: ([number, number] | [number, number, number])[];
  start: string;
  days: number;
  /** Sparse rows: [nodeIdx, ...counts per day]. */
  act: number[][];
  /** Activity count in the last 14 days per node. */
  n14: number[];
  /** Optional extra names per node index, for live matching. */
  aliases?: Record<string, string[]>;
  vault?: string;
  dayNodes?: Record<string, number[]>;
  flowRows?: FlowRow[];
  /** Attention flags by node index (as a string key): reason code, since date, short why. */
  attn?: Record<string, { r: number; since: string; why: string }>;
  /** Snoozed note paths, with the date each snooze ends. */
  snoozed?: Record<string, string>;
}

export interface AttnInfo { r: number; since: string; why: string }

export type FlowRow = [session: string, day: string, repo: string, bits: number, commits: number];

export const KIND_VAR: Record<string, string> = {
  customer: '--cc-1', project: '--cc-3', output: '--cc-7', system: '--cc-4', operation: '--cc-2',
  workflow: '--cc-5', artifact: '--cc-8', hub: '--text-2', other: '--cc-other',
};

export const WINDOW_DAYS = 14;

export interface GraphNode { path: string; kind: string; kindIdx: number; title: string; folder: string }

export interface GraphModel {
  kinds: string[];
  nodes: GraphNode[];
  links: [number, number][];
  days: number;
  start: string;
  offsets: Uint32Array;
  targets: Uint32Array;
  degree: Uint32Array;
  /** Prefix sums, (days + 1) per node: prefix[i * (days + 1) + d + 1] = activity on days 0..d. */
  prefix: Float32Array;
  n14: Float32Array;
  aliases: Record<string, string[]>;
  vault: string;
  /** Notes i links to. */
  out: number[][];
  /** Notes linking to i. A mutual link lands in both lists. */
  inn: number[][];
  dayNodes: Record<string, number[]>;
  flowRows: FlowRow[];
  /** Last day index with activity per node, -1 for none. */
  lastDay: Int16Array;
  /** Every flagged node, snoozed or not. */
  attn: Map<number, AttnInfo>;
  /** Flagged and not snoozed, oldest since first, then highest degree first. */
  attnList: number[];
}

export function varFor(kind: string): string {
  return KIND_VAR[kind] ?? KIND_VAR.other;
}

export function radiusFor(count: number): number {
  const r = 3 + 2.2 * Math.sqrt(Math.max(0, count));
  return Math.min(22, Math.max(3, r));
}

const folderOf = (path: string) => {
  const i = path.lastIndexOf('/');
  return i < 0 ? '' : path.slice(0, i);
};

/** Flagged and not snoozed, oldest since first, then highest degree first. */
export function attnListOf({ attn, nodes, degree }: Pick<GraphModel, 'attn' | 'nodes' | 'degree'>, snoozed: Record<string, string> = {}): number[] {
  return [...attn.keys()]
    .filter((i) => !(nodes[i].path in snoozed))
    .sort((a, b) => (attn.get(a)!.since < attn.get(b)!.since ? -1 : attn.get(a)!.since > attn.get(b)!.since ? 1 : degree[b] - degree[a] || a - b));
}

export function decode(payload: GraphPayload): GraphModel {
  const n = payload.nodes.length;
  const days = payload.days;
  const nodes: GraphNode[] = payload.nodes.map(([path, kindIdx, title]) => ({
    path, kindIdx, title, kind: payload.kinds[kindIdx] ?? 'other', folder: folderOf(path),
  }));
  const degree = new Uint32Array(n);
  const links: [number, number][] = [];
  const out: number[][] = Array.from({ length: n }, () => []);
  const inn: number[][] = Array.from({ length: n }, () => []);
  for (const [a, b, mutual] of payload.links) {
    if (a === b || a < 0 || b < 0 || a >= n || b >= n) continue;
    links.push([a, b]);
    out[a].push(b);
    inn[b].push(a);
    if (mutual) { out[b].push(a); inn[a].push(b); }
    degree[a]++;
    degree[b]++;
  }
  const offsets = new Uint32Array(n + 1);
  for (let i = 0; i < n; i++) offsets[i + 1] = offsets[i] + degree[i];
  const targets = new Uint32Array(offsets[n]);
  const fill = offsets.slice(0, n);
  for (const [a, b] of links) {
    targets[fill[a]++] = b;
    targets[fill[b]++] = a;
  }
  const stride = days + 1;
  const prefix = new Float32Array(n * stride);
  const lastDay = new Int16Array(n).fill(-1);
  for (const row of payload.act) {
    const i = row[0];
    if (i < 0 || i >= n) continue;
    let sum = 0;
    for (let d = 0; d < days; d++) {
      const v = row[d + 1] || 0;
      sum += v;
      if (v > 0) lastDay[i] = d;
      prefix[i * stride + d + 1] = sum;
    }
  }
  const attn = new Map<number, AttnInfo>();
  for (const [key, info] of Object.entries(payload.attn ?? {})) {
    const i = Number(key);
    if (Number.isInteger(i) && i >= 0 && i < n) attn.set(i, info);
  }
  const attnList = attnListOf({ attn, nodes, degree }, payload.snoozed);
  const n14 = Float32Array.from({ length: n }, (_, i) => payload.n14?.[i] ?? 0);
  return { kinds: payload.kinds, nodes, links, days, start: payload.start, offsets, targets, degree, prefix, n14, aliases: payload.aliases ?? {},
    vault: payload.vault ?? '', out, inn, dayNodes: payload.dayNodes ?? {}, flowRows: payload.flowRows ?? [], lastDay, attn, attnList };
}

/** Activity of node i over the `window` days ending at dayEnd (inclusive), O(1). */
export function windowSum(m: GraphModel, i: number, dayEnd: number, window = WINDOW_DAYS): number {
  const stride = m.days + 1;
  const end = Math.min(m.days - 1, Math.max(-1, dayEnd));
  if (end < 0) return 0;
  const from = Math.max(0, end - window + 1);
  return m.prefix[i * stride + end + 1] - m.prefix[i * stride + from];
}

/** How recently node i was touched as of `day`: 2 in the last day bucket, 1 in the last 7 days, else 0. */
export function touchLevel(m: GraphModel, i: number, day: number): 0 | 1 | 2 {
  if (windowSum(m, i, day, 1) > 0) return 2;
  return windowSum(m, i, day, 7) > 0 ? 1 : 0;
}

export function neighborsOf(m: GraphModel, i: number): Uint32Array {
  return m.targets.subarray(m.offsets[i], m.offsets[i + 1]);
}

const NAMED = new Set(['customer', 'project']);
const PATH_RE = /[^\s"'`()<>|]+\.md\b/g;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

interface LiveIndex {
  byBase: Map<string, number[]>;
  terms: { idx: number; re: RegExp }[];
  folders: { idx: number; folder: string }[];
}
const liveIndexes = new WeakMap<GraphModel, LiveIndex>();

function liveIndex(m: GraphModel): LiveIndex {
  let ix = liveIndexes.get(m);
  if (ix) return ix;
  const byBase = new Map<string, number[]>();
  const terms: LiveIndex['terms'] = [];
  const folderCount = new Map<string, number>();
  m.nodes.forEach((node, i) => {
    const base = node.path.slice(node.path.lastIndexOf('/') + 1).toLowerCase();
    (byBase.get(base) ?? byBase.set(base, []).get(base)!).push(i);
    if (!NAMED.has(node.kind)) return;
    const names = [node.title, ...(m.aliases[i] ?? [])].filter((s) => s && s.length >= 4);
    if (names.length) terms.push({ idx: i, re: new RegExp(`(?<![\\p{L}\\p{N}_])(?:${names.map(escapeRe).join('|')})(?![\\p{L}\\p{N}_])`, 'iu') });
    if (node.folder) folderCount.set(node.folder, (folderCount.get(node.folder) ?? 0) + 1);
  });
  // A folder shared by several customer or project notes names none of them, so only unique folders match a cwd.
  const folders = m.nodes
    .map((node, i) => ({ idx: i, folder: node.folder }))
    .filter(({ idx, folder }) => NAMED.has(m.nodes[idx].kind) && folder && folderCount.get(folder) === 1);
  ix = { byBase, terms, folders };
  liveIndexes.set(m, ix);
  return ix;
}

const normPath = (s: string) => s.replace(/\\/g, '/');
const endsWithDir = (cwd: string, folder: string) => cwd === folder || cwd.endsWith('/' + folder);

/** Node indexes touched by sessions that are working or waiting. */
export function liveNodes(sessions: Session[], m: GraphModel): Set<number> {
  const out = new Set<number>();
  const ix = liveIndex(m);
  for (const s of sessions) {
    if (s.status !== 'working' && s.status !== 'waiting') continue;
    const texts: string[] = [];
    if (s.current_tool) texts.push(s.current_tool.summary ?? '', s.current_tool.command ?? '');
    for (const t of (s.trail ?? []).slice(-20)) texts.push(t.text ?? '');
    for (const text of texts) {
      const lower = normPath(text).toLowerCase();
      for (const hit of lower.matchAll(PATH_RE)) {
        const cand = hit[0];
        const base = cand.slice(cand.lastIndexOf('/') + 1);
        for (const idx of ix.byBase.get(base) ?? []) {
          const p = m.nodes[idx].path.toLowerCase();
          // The token regex stops at spaces, so a path with spaces is matched against the whole text.
          if (p === base || cand.endsWith('/' + p) || lower.includes(p)) out.add(idx);
        }
      }
    }
    if (s.ask) for (const t of ix.terms) if (t.re.test(s.ask)) out.add(t.idx);
    for (const dir of [s.cwd, s.content_root]) {
      if (!dir) continue;
      const d = normPath(dir).replace(/\/+$/, '');
      for (const f of ix.folders) if (endsWithDir(d, f.folder)) out.add(f.idx);
    }
  }
  return out;
}
