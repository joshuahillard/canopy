import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, ChevronUp, Maximize, Minus, Plus, Search } from 'lucide-react';
import { Button, IconButton, Shimmer } from '../ui';
import { request } from '../request';
import type { State as LiveState } from '../shared';
import { FlowSankey, type Flow } from './FlowSankey';
import { FocusPanel, type CommitRow } from './FocusPanel';
import { HeatLegend, Heatmap, type HeatDay } from './Heatmap';
import { Scrubber, histogram } from './Scrubber';
import { WorkGraphCanvas, type GraphControls } from './WorkGraphCanvas';
import { decode, liveNodes, varFor, type GraphModel, type GraphPayload } from './model';

const POLL_MS = 60_000;
const LIVE_MS = 5_000;

export interface WorkGraphPayload extends GraphPayload { heat: HeatDay[]; flow: Flow; commits: Record<string, CommitRow[]>; generated: string }

type State =
  | { kind: 'loading' }
  | { kind: 'needsVault' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; payload: WorkGraphPayload; model: GraphModel; sig: string };

/** What the canvas layout depends on; a refetch with the same signature keeps the old model so the layout does not restart. */
const signature = (p: WorkGraphPayload) => `${p.nodes.length}:${p.links.length}:${p.start}:${p.days}:${p.act.length}:${p.n14.reduce((a, b) => a + b, 0)}`;

/** Best title match for the search box: a prefix beats a substring, then the busier note wins. */
export function bestMatch(m: GraphModel, query: string): number | null {
  const q = query.trim().toLowerCase();
  if (!q) return null;
  let best: number | null = null, bestScore = -1;
  m.nodes.forEach((n, i) => {
    const t = n.title.toLowerCase();
    const at = t.indexOf(q);
    if (at < 0) return;
    const score = (at === 0 ? 2 : 1) * 1e6 + m.n14[i] * 1e3 + m.degree[i];
    if (score > bestScore) { best = i; bestScore = score; }
  });
  return best;
}

const OTHER_MIN = 5;

export function kindCounts(m: GraphModel): [string, number][] {
  const c = new Map<string, number>();
  for (const n of m.nodes) c.set(n.kind, (c.get(n.kind) ?? 0) + 1);
  // Kinds with fewer than OTHER_MIN notes fold into one "other" chip so the legend stays on one row.
  const out = [...c].filter(([, n]) => n >= OTHER_MIN).sort((a, b) => b[1] - a[1]);
  const rest = [...c].reduce((s, [, n]) => (n < OTHER_MIN ? s + n : s), 0);
  return rest ? [...out, ['other', rest]] : out;
}

function useGraph(): [State, () => void] {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let off = false;
    const fail = (message: string) => setState((s) => (s.kind === 'ready' ? s : { kind: 'error', message }));
    const load = async () => {
      try {
        const body = await request<WorkGraphPayload | { needsVault: true } | { error: string }>('api/workgraph/graph');
        if (off) return;
        if ('needsVault' in body) setState({ kind: 'needsVault' });
        else if ('error' in body) fail(body.error);
        else setState((s) => {
          const sig = signature(body);
          return { kind: 'ready', payload: body, sig, model: s.kind === 'ready' && s.sig === sig ? s.model : decode(body) };
        });
      } catch (e) {
        if (!off) fail(e instanceof Error ? e.message : 'Could not read the work graph');
      }
    };
    void load();
    const timer = setInterval(() => void load(), POLL_MS);
    return () => { off = true; clearInterval(timer); };
  }, [tick]);
  const retry = useCallback(() => { setState({ kind: 'loading' }); setTick((t) => t + 1); }, []);
  return [state, retry];
}

const openVaultSettings = () => window.dispatchEvent(new CustomEvent('canopy:open-settings', { detail: 'vault' }));

export function WorkGraphView() {
  const [state, retry] = useGraph();
  if (state.kind === 'loading') return <div className="wg-root wg-center" role="status"><Shimmer>Reading your notes</Shimmer></div>;
  if (state.kind === 'needsVault') {
    return (
      <div className="wg-root wg-center">
        <p className="wg-quiet">Set your vault folder in Settings &gt; Vault</p>
        <Button variant="primary" onClick={openVaultSettings}>Open Settings</Button>
      </div>
    );
  }
  if (state.kind === 'error') {
    return (
      <div className="wg-root wg-center" role="alert">
        <p className="wg-quiet">{state.message}</p>
        <Button onClick={retry}>Retry</Button>
      </div>
    );
  }
  return <Ready payload={state.payload} model={state.model} />;
}

function Ready({ payload, model }: { payload: WorkGraphPayload; model: GraphModel }) {
  const [day, setDay] = useState<number | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [drawer, setDrawer] = useState(true);
  const [sessions, setSessions] = useState<LiveState['sessions']>({});
  const searchRef = useRef<HTMLInputElement>(null);
  const controls = useRef<GraphControls | null>(null);

  // The cached /api/state (ETag) carries each hooked session's ask, current tool and trail, so a short poll is cheaper than a second event stream.
  useEffect(() => {
    let off = false;
    const load = () => request<LiveState>('api/state').then((s) => { if (!off) setSessions(s.sessions); }, () => {});
    load();
    const id = setInterval(() => { if (!document.hidden) load(); }, LIVE_MS);
    return () => { off = true; clearInterval(id); };
  }, []);
  const live = useMemo(() => liveNodes(Object.values(sessions), model), [sessions, model]);
  const hist = useMemo(() => histogram(payload.act, payload.days), [payload.act, payload.days]);
  const kinds = useMemo(() => kindCounts(model), [model]);
  const hasFocus = focus !== null && !!model.nodes[focus];

  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') { const hit = bestMatch(model, query); if (hit !== null) setFocus(hit); }
    else if (e.key === 'Escape') { setQuery(''); e.currentTarget.blur(); }
  };

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || t?.closest('input, textarea, [contenteditable]')) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className={`wg-root ${hasFocus ? 'has-focus' : ''}`}>
      <div className="wg-canvas">
        <WorkGraphCanvas model={model} day={day} live={live} focus={focus} onFocus={setFocus} controls={controls} />
      </div>
      <div className="wg-top">
        <div className="wg-chips">
          {kinds.map(([kind, n]) => (
            <span key={kind} className="wg-chip cg-glass-sm"><i style={{ background: `var(${varFor(kind)})` }} aria-hidden />{kind}<b>{n}</b></span>
          ))}
          {live.size > 0 && <span className="wg-chip wg-chip-live cg-glass-sm" role="status"><i aria-hidden />{live.size} live</span>}
        </div>
        <div className="wg-search">
          <Search size={16} aria-hidden />
          <input ref={searchRef} className="st-input" type="search" placeholder="Search notes" aria-label="Search notes" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onSearchKey} />
        </div>
        <IconButton icon={Plus} label="Zoom in" onClick={() => controls.current?.zoomBy(1.4)} />
        <IconButton icon={Minus} label="Zoom out" onClick={() => controls.current?.zoomBy(1 / 1.4)} />
        <IconButton icon={Maximize} label="Fit graph" onClick={() => controls.current?.fit()} />
      </div>
      {hasFocus && <FocusPanel model={model} commits={payload.commits} focus={focus} day={day} onFocus={setFocus} />}
      {drawer ? (
        <div className="wg-drawer cg-glass">
          <section className="wg-dsec wg-dsec-heat">
            <div className="wg-panel-h">This year<HeatLegend /><span>{payload.heat.reduce((s, h) => s + h.total, 0).toLocaleString('en-US')} events</span></div>
            <Heatmap heat={payload.heat} />
          </section>
          <section className="wg-dsec wg-dsec-flow">
            <div className="wg-panel-h">Ask to shipped<span>same session, last year</span></div>
            <FlowSankey flow={payload.flow} />
          </section>
          <IconButton className="wg-collapse" icon={ChevronDown} label="Hide year and flow" onClick={() => setDrawer(false)} />
        </div>
      ) : (
        <IconButton className="wg-expand cg-glass-sm" icon={ChevronUp} label="Show year and flow" onClick={() => setDrawer(true)} />
      )}
      <div className="wg-scrub-wrap">
        <Scrubber start={payload.start} days={payload.days} hist={hist} day={day} onDay={setDay} />
      </div>
    </div>
  );
}
