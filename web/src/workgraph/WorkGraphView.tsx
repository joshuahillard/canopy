import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { ChevronDown, ChevronUp, LocateFixed, Maximize, Minus, Plus, Search, X } from 'lucide-react';
import { Button, IconButton, Segmented, Shimmer } from '../ui';
import { request } from '../request';
import { COMMAND_EVENT } from '../useShortcuts';
import type { State as LiveState } from '../shared';
import { usePoll } from '../components/homeParts';
import { setInfraParams, setInfraTab } from '../infra/route';
import { infraCardFor } from '../infra/model';
import type { Infra } from '../infra/types';
import { FlowSankey, type Flow, type FlowSegment } from './FlowSankey';
import { FlowList } from './FlowList';
import { useNoteActions } from './actions';
import { AttentionList } from './AttentionList';
import type { CommitRow } from './FocusPanel';
import { HeatLegend, Heatmap, fmtDay, type HeatDay } from './Heatmap';
import { NotePanel, panelRows } from './NotePanel';
import { Scrubber, histogram } from './Scrubber';
import { WorkGraphCanvas, type GraphControls } from './WorkGraphCanvas';
import { decode, liveNodes, varFor, type GraphModel, type GraphPayload } from './model';
import { kindCounts, lensMask, searchNotes, useGraphNav, visibleMask, type Depth } from './nav';

const POLL_MS = 60_000;
const LIVE_MS = 5_000;

export interface WorkGraphPayload extends GraphPayload { heat: HeatDay[]; flow: Flow; commits: Record<string, CommitRow[]>; generated: string }

type State =
  | { kind: 'loading' }
  | { kind: 'needsVault' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; payload: WorkGraphPayload; model: GraphModel; sig: string };

/** FNV-1a of a string, to compare large payload parts cheaply. */
const hashOf = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
/** Everything the canvas reads from the model; a refetch with the same signature keeps the old model so the layout does not restart. */
const signature = (p: WorkGraphPayload) => `${hashOf(JSON.stringify([p.kinds, p.nodes, p.links, p.act, p.n14, p.aliases ?? null]))}:${p.start}:${p.days}:${Object.keys(p.attn ?? {}).join(',')}`;

function useGraph(): [State, () => void, () => void] {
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
          const model = decode(body);
          // Same layout: keep the node array the canvas is keyed on, so snoozes, flow rows and day lists refresh without a restart.
          return { kind: 'ready', payload: body, sig, model: s.kind === 'ready' && s.sig === sig ? { ...model, nodes: s.model.nodes } : model };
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
  const refetch = useCallback(() => setTick((t) => t + 1), []);
  return [state, retry, refetch];
}

const openVaultSettings = () => window.dispatchEvent(new CustomEvent('canopy:open-settings', { detail: 'vault' }));

export function WorkGraphView() {
  const [state, retry, refetch] = useGraph();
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
  return <Ready payload={state.payload} model={state.model} refetch={refetch} />;
}

const DEPTHS = [{ value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3', label: '3' }];
const BUSY_N = 5;
const SEARCH_N = 8;

function Ready({ payload, model, refetch }: { payload: WorkGraphPayload; model: GraphModel; refetch: () => void }) {
  const g = useGraphNav(model);
  const { nav } = g;
  const [day, setDay] = useState<number | null>(null);
  const [drawer, setDrawer] = useState(true);
  const [playing, setPlaying] = useState(false);
  const actions = useNoteActions(model, refetch);
  const [sessions, setSessions] = useState<LiveState['sessions']>({});
  const [active, setActive] = useState(-1);
  const [segment, setSegment] = useState<FlowSegment | null>(null);
  const [center, setCenter] = useState<{ idx: number; nonce: number } | null>(null);
  const [searching, setSearching] = useState(false);
  const [hit, setHit] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const controls = useRef<GraphControls | null>(null);
  const cards = usePoll<Infra>('/api/infra', 60_000, ['cards'])?.cards;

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
  const mask = useMemo(() => visibleMask(model, nav), [model, nav]);
  // Chips count against the mask the lens and filters leave, so a narrowed view reads visible/total.
  const narrowed = useMemo(() => lensMask(model, mask, nav), [model, mask, nav]);
  const kinds = useMemo(() => kindCounts(model, narrowed), [model, narrowed]);
  const busy = useMemo(
    () => model.nodes.map((_, i) => i).filter((i) => model.n14[i] > 0).sort((a, b) => model.n14[b] - model.n14[a] || model.degree[b] - model.degree[a]).slice(0, BUSY_N),
    [model],
  );
  const results = useMemo(() => searchNotes(model, nav.q, SEARCH_N), [model, nav.q]);
  // A poll can shrink the hits under the same query, so the highlight never points past the list.
  const hitOn = Math.min(hit, Math.max(results.length - 1, 0));
  const note = nav.note;
  const rows = useMemo(() => { if (note == null) return []; const r = panelRows(model, note); return [...r.links, ...r.backlinks]; }, [model, note]);
  const systemsId = note != null && cards ? infraCardFor(model.nodes[note], cards) : null;

  useEffect(() => { setActive(-1); }, [note]);
  useEffect(() => { setHit(0); }, [nav.q]);

  const bump = (idx: number) => setCenter((c) => ({ idx, nonce: (c?.nonce ?? 0) + 1 }));
  const jump = (i: number) => { g.select(i); g.setQ(''); bump(i); searchRef.current?.blur(); };
  const hop = (i: number) => { g.select(i); if (!nav.local) bump(i); };
  const open = (i: number) => actions.open(model.nodes[i].path);
  const pick = (i: number) => { g.select(i); bump(i); };
  const toggleKinds = (list: string[]) => {
    const hide = new Set(nav.hide);
    const all = list.every((k) => hide.has(k));
    for (const k of list) { if (all) hide.delete(k); else hide.add(k); }
    setInfraParams({ ghide: [...hide].join(',') }, { push: true });
  };

  const onSearchKey = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (results.length) setHit((h) => (h + (e.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length);
    } else if (e.key === 'Enter') {
      if (results.length) jump(results[hitOn]);
    } else if (e.key === 'Escape') { g.setQ(''); e.currentTarget.blur(); }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || t?.closest('input, textarea, select, [contenteditable], [role="radiogroup"]')) return;
      const k = e.key;
      const move = (d: number) => { e.preventDefault(); if (rows.length) setActive((a) => Math.min(rows.length - 1, Math.max(0, a + d))); };
      if (k === 'Escape') {
        if (nav.q) g.setQ('');
        else if (nav.attn) g.toggleAttn();
        else if (segment) setSegment(null);
        else if (note != null) g.select(null);
      }
      else if (k === 'ArrowDown') move(1);
      else if (k === 'ArrowUp') move(-1);
      else if (k === 'Enter') { if (active >= 0 && rows[active] != null && !t?.closest('button, a')) { e.preventDefault(); hop(rows[active]); } }
      else if (k === 'ArrowLeft') { if (g.canBack) g.back(); }
      else if (k === 'ArrowRight') { if (g.canForward) g.forward(); }
      else if (k === 'o') { if (note != null) open(note); }
      else if (k === '/') { e.preventDefault(); searchRef.current?.focus(); }
      else if (k === 'f') controls.current?.fit();
      else if (k === 'l') g.toggleLocal();
      else if (k === '1' || k === '2' || k === '3') g.setDepth(Number(k) as Depth);
    };
    // With no listbox open, the app's capture-phase shortcuts take / for the chat composer and re-send it as a command.
    const onCmd = (e: Event) => { if ((e as CustomEvent<{ id?: string }>).detail?.id === 'session.focusComposer') searchRef.current?.focus(); };
    window.addEventListener('keydown', onKey);
    window.addEventListener(COMMAND_EVENT, onCmd);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener(COMMAND_EVENT, onCmd); };
  });

  const fitKey = [nav.local, nav.depth, nav.local ? note : '', [...nav.hide].sort().join(','), nav.day].join('|');
  const showHint = note == null && !nav.attn;

  return (
    <div className={`wg-root ${note != null ? 'has-focus' : ''} ${drawer ? '' : 'drawer-off'}`}>
      <div className="wg-canvas">
        <WorkGraphCanvas
          model={model} day={day} live={live} focus={note} onFocus={g.select} controls={controls}
          mask={mask} fitKey={fitKey} center={center} onOpen={open}
          initialView={nav.zoom} onView={g.setZoom} attnOnly={nav.attn} playing={playing}
        />
      </div>
      <div className="wg-top">
        <div className="wg-chips">
          {kinds.map(([label, n, list, seen]) => {
            const on = !list.every((k) => nav.hide.has(k));
            return (
              <button key={label} type="button" className="wg-chip wg-chip-btn cg-glass-sm" aria-pressed={on} onClick={() => toggleKinds(list)}>
                <i style={{ background: `var(${varFor(label)})` }} aria-hidden />{label}<b>{seen < n ? `${seen}/${n}` : n}</b>
              </button>
            );
          })}
          {live.size > 0 && <span className="wg-chip wg-chip-live cg-glass-sm" role="status"><i aria-hidden />{live.size} live</span>}
        </div>
        <button type="button" className="wg-chip wg-chip-btn wg-chip-attn cg-glass-sm" aria-pressed={nav.attn} onClick={g.toggleAttn}>
          <i className="wg-attn-dot" aria-hidden />Needs attention<b>{model.attnList.length}</b>
        </button>
        <Button icon={LocateFixed} variant={nav.local ? 'primary' : 'default'} aria-pressed={nav.local} onClick={g.toggleLocal}>Local</Button>
        {nav.local && <Segmented label="Local depth" value={String(nav.depth)} options={DEPTHS} onChange={(v) => g.setDepth(Number(v) as Depth)} />}
        {nav.day && (
          <span className="wg-chip wg-chip-day cg-glass-sm">
            {fmtDay(nav.day)}
            <button type="button" className="wg-x" aria-label="Clear day filter" onClick={() => g.setDay(null)}><X size={14} /></button>
          </span>
        )}
        <div className="wg-search">
          <Search size={16} aria-hidden />
          <input
            ref={searchRef} className="st-input" type="search" placeholder="Search notes" aria-label="Search notes" autoComplete="off"
            role="combobox" aria-expanded={searching && results.length > 0} aria-controls="wg-hits" aria-activedescendant={searching && results.length ? `wg-hit-${hitOn}` : undefined}
            value={nav.q} onChange={(e) => g.setQ(e.target.value)} onKeyDown={onSearchKey} onFocus={() => setSearching(true)} onBlur={() => setSearching(false)}
          />
          {searching && results.length > 0 && (
            <ul id="wg-hits" role="listbox" aria-label="Matching notes" className="wg-hits cg-glass-sm" onMouseDown={(e) => e.preventDefault()}>
              {results.map((i, r) => (
                <li key={i} id={`wg-hit-${r}`} role="option" aria-selected={r === hitOn} className={`wg-hit ${r === hitOn ? 'is-on' : ''}`} onMouseEnter={() => setHit(r)} onClick={() => jump(i)}>
                  <i style={{ background: `var(${varFor(model.nodes[i].kind)})` }} aria-hidden />
                  <span className="wg-row-t">{model.nodes[i].title}</span>
                  <span className="wg-row-m">{model.nodes[i].kind}</span>
                </li>
              ))}
            </ul>
          )}
          {searching && nav.q.trim() && results.length === 0 && <p className="wg-hits wg-nohits cg-glass-sm" role="status">No notes match &ldquo;{nav.q.trim()}&rdquo;</p>}
        </div>
        <IconButton icon={Plus} label="Zoom in" onClick={() => controls.current?.zoomBy(1.4)} />
        <IconButton icon={Minus} label="Zoom out" onClick={() => controls.current?.zoomBy(1 / 1.4)} />
        <IconButton icon={Maximize} label="Fit graph" onClick={() => controls.current?.fit()} />
      </div>
      {note != null && (
        <NotePanel
          model={model} commits={payload.commits} note={note} day={day}
          trail={g.trail} canBack={g.canBack} canForward={g.canForward} onBack={g.back} onForward={g.forward}
          actions={actions} onHop={hop} onClose={() => g.select(null)}
          active={active} onActive={setActive}
          systemsLabel={systemsId ? 'Show in Systems' : null}
          onSystems={systemsId ? () => { setInfraTab('systems'); setInfraParams({ card: systemsId }, { push: false }); } : undefined}
        />
      )}
      {nav.attn && <AttentionList model={model} selected={note} actions={actions} onSelect={pick} onClose={g.toggleAttn} />}
      {actions.status && <div className={`wg-status cg-glass-sm ${actions.status.error ? 'is-error' : ''}`} role={actions.status.error ? 'alert' : 'status'}>{actions.status.text}</div>}
      {showHint && (
        <div className={`wg-hint cg-glass-sm ${drawer ? '' : 'is-low'}`}>
          <p>Click a note to see its links. <kbd>/</kbd> to search.</p>
          {busy.length > 0 && (
            <div className="wg-busy" role="group" aria-label="Busy this fortnight">
              <span>Busy this fortnight</span>
              {busy.map((i) => <button key={i} type="button" className="wg-chip wg-chip-btn" onClick={() => hop(i)} title={model.nodes[i].path}>{model.nodes[i].title}</button>)}
            </div>
          )}
        </div>
      )}
      {drawer && segment && <FlowList model={model} segment={segment} onClose={() => setSegment(null)} onDay={g.setDay} />}
      {drawer ? (
        <div className="wg-drawer cg-glass">
          <section className="wg-dsec wg-dsec-heat">
            <div className="wg-panel-h">This year<HeatLegend /><span>{payload.heat.reduce((s, h) => s + h.total, 0).toLocaleString('en-US')} events</span></div>
            <Heatmap heat={payload.heat} selected={nav.day} onDay={g.setDay} enabled={(d) => d in model.dayNodes} />
          </section>
          <section className="wg-dsec wg-dsec-flow">
            <div className="wg-panel-h">Ask to shipped<span>same session, last year</span></div>
            <FlowSankey flow={payload.flow} active={segment} onSegment={setSegment} />
          </section>
          <IconButton className="wg-collapse" icon={ChevronDown} label="Hide year and flow" onClick={() => setDrawer(false)} />
        </div>
      ) : (
        <IconButton className="wg-expand cg-glass-sm" icon={ChevronUp} label="Show year and flow" onClick={() => setDrawer(true)} />
      )}
      <div className="wg-scrub-wrap">
        <Scrubber start={payload.start} days={payload.days} hist={hist} day={day} onDay={setDay} onPlayingChange={setPlaying} />
      </div>
    </div>
  );
}
