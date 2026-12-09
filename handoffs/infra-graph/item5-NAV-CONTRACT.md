# Item 5 nav variants: contracts between the five pieces

Repo: /Users/joshuahillard/Developer/worktrees/canopy/feat-infra-and-work-graph. Folder: web/src/workgraph. No git. Edit only your piece's files.

## Variants, selected by URL param nav=a|b (default b)
- A, "Start local": on load with no gnote, select hottest(m) and show local mode at depth 1. Only the neighborhood is drawn and the canvas fits to it. Depth 1/2/3 expands it, and `l` or the Local toggle shows everything.
- B, "Overview with a lens": the full graph, laid out with kinds clustered by forceX/forceY toward per-kind anchors on a ring. Labels show for the top 30 hubs by degree, plus selected, hovered and live nodes and the selected note's neighbors. Past zoom k >= 1.6, all visible hub, customer and project labels show. Kind chips, the day and search act as a lens through the mask.
- Both variants:
  - hover dims non-neighbors;
  - click selects a note and opens the NotePanel;
  - double-click opens the note in Obsidian;
  - nodes can be dragged;
  - search jumps to a note and centers it;
  - a heatmap day click sets gday;
  - a Sankey segment click opens FlowList;
  - the scrubber still sets the day index as today.

## URL (web/src/infra/route.ts, exists now)
`setInfraParams(patch: Record<string, string|null>, { push: boolean })` (null or '' deletes) and `useInfraParams(): URLSearchParams` (new object after every change and popstate).
Params:
- gnote: vault-relative path with .md. Push.
- gdepth: '0' means local off, '1' to '3' set the depth. Absent means the variant default: A is 1, B is 0. Push.
- ghide: kinds, comma-separated. Push.
- gday: YYYY-MM-DD. Push.
- gz: `k,x,y`. Replace, on a 300 ms settle.
- gq: search text. Replace.
- nav: 'a' or 'b'. Shared with the Systems tab.

## Piece 5: server (server/workGraphData.mjs and its test)
Payload additions:
- `links`: each entry becomes `[source, target]` or `[source, target, 1]`. Source is the note whose frontmatter or wikilink names target. The trailing 1 means target also links back.
- `vault`: path.basename(vault root).
- `dayNodes`: `Record<'YYYY-MM-DD', number[]>`. Node indices touched that day, for the last 365 days, capped at 200 per day. Built the same way `act` maps receipts to notes.
- `flowRows`: `[session8, 'YYYY-MM-DD', repo, bits, commits][]`. bits: 1 ask, 2 ticket, 4 shipped. Newest first, capped at 400. No ask or intent text ever.

## Piece 1: model.ts, new nav.ts, tests
model.ts:
- `GraphPayload.links: ([number, number] | [number, number, number])[]`; optional `vault?: string`, `dayNodes?: Record<string, number[]>`, `flowRows?: FlowRow[]`.
- `export type FlowRow = [session: string, day: string, repo: string, bits: number, commits: number]`.
- `GraphModel` adds:
  - `vault: string` ('' if absent)
  - `out: number[][]`: notes i links to
  - `inn: number[][]`: notes linking to i (a mutual link lands in both)
  - `dayNodes: Record<string, number[]>`
  - `flowRows: FlowRow[]`
- `links` keeps `[number, number][]`. offsets, targets and degree are unchanged.

nav.ts:
```ts
export type NavVariant = 'a' | 'b';
export type Depth = 1 | 2 | 3;
export interface NavState { variant: NavVariant; note: number | null; local: boolean; depth: Depth; hide: Set<string>; day: string | null; q: string; zoom: [number, number, number] | null }
export interface GraphNav {
  nav: NavState;
  trail: number[];                 // breadcrumb, oldest first, at most 5, last = nav.note
  canBack: boolean; canForward: boolean;
  select(i: number | null): void;  // push gnote
  back(): void; forward(): void;   // history.back() / history.forward()
  setDepth(d: Depth): void;        // also turns local on
  toggleLocal(): void;
  toggleKind(kind: string): void;
  setDay(d: string | null): void;
  setQ(q: string): void;           // replace
  setZoom(z: [number, number, number]): void; // replace
}
export function readNav(p: URLSearchParams, m: GraphModel): NavState;
export function useGraphNav(m: GraphModel): GraphNav;
export function neighborhood(m: GraphModel, i: number, depth: Depth): Uint8Array; // 0 = not reached, else hops + 1
export function visibleMask(m: GraphModel, nav: NavState): Uint8Array | null;     // null = everything visible
export function hottest(m: GraphModel): number;                                    // max n14, then degree
export function topHubs(m: GraphModel, n: number): Set<number>;                    // by degree
export function obsidianUri(vault: string, path: string): string; // obsidian://open?vault=<enc>&file=<enc path without .md>
export function searchNotes(m: GraphModel, q: string, limit: number): number[];    // title then path match, prefix first
```

## Piece 2: WorkGraphCanvas.tsx
```ts
export interface WorkGraphCanvasProps {
  model: GraphModel; day: number | null; live: Set<number>;
  focus: number | null; onFocus: (i: number | null) => void;
  controls?: { current: GraphControls | null };
  variant: NavVariant;                         // 'b' clusters kinds at layout time; layout runs once per model+variant
  mask: Uint8Array | null;                     // 0 = not drawn, not hittable
  fitKey: string;                              // when it changes, fit to the visible nodes
  center: { idx: number; nonce: number } | null; // center on idx when nonce changes
  onOpen: (i: number) => void;                 // double-click
  onHover?: (i: number | null) => void;        // at most once per frame
  initialView?: [number, number, number] | null;
  onView?: (z: [number, number, number]) => void; // 300 ms after pan or zoom settles
}
export interface GraphControls { zoomBy: (f: number) => void; fit: () => void; centerOn: (i: number) => void }
```

## Piece 3: panels (new NotePanel.tsx, new FlowList.tsx, new panels.css; changes to Heatmap.tsx and FlowSankey.tsx)
```ts
// NotePanel.tsx
export function panelRows(m: GraphModel, i: number): { links: number[]; backlinks: number[] }; // each sorted by degree desc, capped at 50
export interface NotePanelProps {
  model: GraphModel; commits: Record<string, CommitRow[]>; note: number; day: number | null;
  trail: number[]; canBack: boolean; canForward: boolean;
  onBack(): void; onForward(): void; onHop(i: number): void; onOpen(i: number): void; onClose(): void;
  active: number;                  // keyboard row index into [...links, ...backlinks], -1 for none
  onActive(k: number): void;
  systemsLabel?: string | null; onSystems?(): void;   // "Show in Systems" when set
}
export function NotePanel(p: NotePanelProps): JSX.Element;
// Heatmap.tsx
export function Heatmap(p: { heat: HeatDay[]; selected: string | null; onDay: (d: string | null) => void; enabled?: (date: string) => boolean }): JSX.Element;
// FlowSankey.tsx
export type FlowSegment = 'asks' | 'tickets' | 'shipped' | 'noTicket' | 'notShipped';
export function FlowSankey(p: { flow: Flow; active: FlowSegment | null; onSegment: (s: FlowSegment | null) => void }): JSX.Element;
export function rowsFor(rows: FlowRow[], s: FlowSegment): FlowRow[];
// FlowList.tsx
export function FlowList(p: { model: GraphModel; segment: FlowSegment; onClose(): void; onDay(d: string): void }): JSX.Element;
```
panels.css is imported by piece 4 in web/tailwind.css.

## Piece 4: WorkGraphView.tsx, workgraph.css, web/tailwind.css (one import line), web/src/tokens.css (new tokens only)
Wires the pieces together and builds the rest:
- kind chips become toggle buttons with aria-pressed;
- search with a results list;
- a Local toggle and a depth Segmented control;
- an active-day chip with a clear button;
- the key map;
- the variant switch;
- the gz debounce.
