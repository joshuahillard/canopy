import { useEffect, useRef } from 'react';
import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from 'd3-force';
import { varFor, windowSum, radiusFor, neighborsOf, touchLevel, type GraphModel } from './model';

export interface WorkGraphCanvasProps {
  model: GraphModel;
  /** Day index into the payload range, or null for "now" (the 14-day count from the payload). */
  day: number | null;
  live: Set<number>;
  focus: number | null;
  onFocus: (i: number | null) => void;
  /** Filled with zoom controls for the toolbar buttons. */
  controls?: { current: GraphControls | null };
  /** 0 = not drawn and not hittable. null = everything visible. */
  mask: Uint8Array | null;
  /** When it changes, fit to the visible nodes. */
  fitKey: string;
  /** Ease the view so idx sits at the center of the band when nonce changes. */
  center: { idx: number; nonce: number } | null;
  onOpen: (i: number) => void;
  onHover?: (i: number | null) => void;
  initialView?: [number, number, number] | null;
  onView?: (z: [number, number, number]) => void;
  /** Dim everything except the nodes flagged for attention. */
  attnOnly?: boolean;
  /** True while the scrubber plays: nodes that first become active fade in, and the loop stays alive. */
  playing?: boolean;
}

export interface GraphControls { zoomBy: (f: number) => void; fit: () => void; centerOn: (i: number) => void }

interface Pt extends SimulationNodeDatum { index: number }
interface Palette { kinds: string[]; text: string; text3: string; attn: string }
interface Tokens { settle: number; fade: number; appear: number; pulse: number; g24: number; g7: number; stale: number; ringW: number }
interface Tween { key: string; t0: number; dur: number; step: (e: number) => void; done?: () => void }
interface EdgeCache { canvas: HTMLCanvasElement; scale: number; x: number; y: number; w: number; h: number }

const MIN_K = 0.05;
const MAX_K = 6;
const TICKS = 300;
const TOP_HUBS = 30;
const ZOOM_LABELS = 1.6;
const LABEL_MAX = 36;
const LABEL_KINDS = new Set(['hub', 'customer', 'project']);
const EDGE_ALPHA = 0.1;
const MAX_CACHE_SIDE = 4096;
const GLOW = 64;
const STALE_DAYS = 30;
const DIMMED_ALPHA = 0.12;
const OFF = 7;
const ease = (u: number) => 1 - Math.pow(1 - u, 3);
const NONE: Set<number> = new Set();

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || 'gray';

function readPalette(model: GraphModel): Palette {
  return { kinds: model.kinds.map((k) => cssVar(varFor(k))), text: cssVar('--text-primary'), text3: cssVar('--text-3'), attn: cssVar('--wg-attn') };
}

function makeSprite(color: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = GLOW;
  const g = c.getContext('2d')!;
  g.fillStyle = color;
  g.fillRect(0, 0, GLOW, GLOW);
  // Fade by mask so any CSS color syntax works without parsing it.
  const mask = g.createRadialGradient(GLOW / 2, GLOW / 2, 0, GLOW / 2, GLOW / 2, GLOW / 2);
  mask.addColorStop(0, 'rgba(0,0,0,1)');
  mask.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalCompositeOperation = 'destination-in';
  g.fillStyle = mask;
  g.fillRect(0, 0, GLOW, GLOW);
  return c;
}

export function WorkGraphCanvas(props: WorkGraphCanvasProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const api = useRef<{ dirty: () => void; refocus: () => void; remask: () => void; reattn: () => void; fit: () => void; centerOn: (i: number) => void; dayChanged: (prev: number | null, cur: number | null) => void } | null>(null);
  const lastKey = useRef(props.fitKey);
  const lastNonce = useRef(props.center?.nonce);
  const prevDay = useRef(props.day);

  // Everything per-frame lives in this effect's closure and in refs; React never re-renders for graph state.
  useEffect(() => {
    const wrap = wrapRef.current!;
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext('2d')!;
    const model = props.model;
    const n = model.nodes.length;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const perf = location.search.includes('perf=1');
    if (perf) (window as unknown as { __wgStats: unknown }).__wgStats = { frames: 0, lastDrawMs: 0 };

    let w = 0, h = 0, dpr = 1;
    const view = { x: 0, y: 0, k: 1 };
    let needFit = true;
    let raf = 0, hraf = 0, isDirty = false, hover: number | null = null;
    let hoverSet: Uint8Array | null = null;
    let ptr: { x: number; y: number } | null = null;
    let dragIdx = -1;
    const tweens: Tween[] = [];
    let tk: Tokens = { settle: 600, fade: 200, appear: 160, pulse: 2400, g24: 0.5, g7: 0.22, stale: 0.3, ringW: 2 };
    // Hover and focus dim: dimA fades 0..1 over the last dim set, so the cached edge bitmap is only alpha-blended.
    let dimA = 0, dimTarget = 0, lastDimSet: Uint8Array | null = null, lastAttnOnly = false;
    let appearSet = NONE, appearU = 1;
    let settling = false, pendingSettle = false;
    let touchDay = -2;
    let viewTimer = 0;
    const vis = (i: number) => { const m = propsRef.current.mask; return !m || m[i] !== 0; };
    let palette = readPalette(model);
    let sprites: HTMLCanvasElement[] = palette.kinds.map(makeSprite);
    let edges: EdgeCache | null = null;
    let settle = 0;
    let fontFamily = '';
    let labelPx = 12.5;

    // Layout: synchronous, off screen, then the simulation is stopped for good.
    const pts: Pt[] = model.nodes.map((_, index) => {
      const a = index * 2.399963;
      const r = 12 * Math.sqrt(index + 1);
      return { index, x: Math.cos(a) * r, y: Math.sin(a) * r };
    });
    // Each kind is pulled toward an anchor on a ring (hubs sit in the middle) so kinds cluster.
    const ringKinds = model.kinds.map((_, i) => i).filter((i) => model.kinds[i] !== 'hub');
    const ringR = 9 * Math.sqrt(n + 1);
    const anchor = model.nodes.map((nd) => {
      const slot = ringKinds.indexOf(nd.kindIdx);
      if (slot < 0) return [0, 0];
      const a = (slot / Math.max(1, ringKinds.length)) * Math.PI * 2;
      return [Math.cos(a) * ringR, Math.sin(a) * ringR];
    });
    const sim = forceSimulation(pts)
      .force('link', forceLink<Pt, { source: number; target: number }>(model.links.map(([source, target]) => ({ source, target }))).distance(30).strength(0.08))
      .force('charge', forceManyBody<Pt>().strength(-40).distanceMax(400))
      .force('center', forceCenter(0, 0))
      .force('collide', forceCollide<Pt>((d) => radiusFor(model.n14[d.index]) + 1))
      .force('kx', forceX<Pt>((d) => anchor[d.index][0]).strength(0.06))
      .force('ky', forceY<Pt>((d) => anchor[d.index][1]).strength(0.06))
      .stop();
    const sx = Float32Array.from(pts, (p) => p.x ?? 0), sy = Float32Array.from(pts, (p) => p.y ?? 0);
    sim.tick(TICKS);
    const lx = Float32Array.from(pts, (p) => p.x ?? 0), ly = Float32Array.from(pts, (p) => p.y ?? 0);
    pendingSettle = settling = true;

    const rad = new Float32Array(n);
    const bucket = new Uint8Array(n);
    const kindLists: number[][] = model.kinds.map(() => []);
    model.nodes.forEach((node, i) => kindLists[node.kindIdx]?.push(i));
    const byDegree = Array.from({ length: n }, (_, i) => i).sort((a, b) => model.degree[b] - model.degree[a]);
    let focusSet: Uint8Array | null = null;
    const touch = new Uint8Array(n), stale = new Uint8Array(n), attnMask = new Uint8Array(n), bcount = new Int32Array(8);
    for (const i of model.attnList) attnMask[i] = 1;

    let pulseTimer = 0;
    const dirty = () => {
      isDirty = true;
      if (!raf) raf = requestAnimationFrame(frame);
    };
    const doFit = () => { fit(); dirty(); };
    api.current = { dirty, refocus: () => { setFocusSet(); syncDim(); dirty(); }, dayChanged, remask: () => { buildEdges(); dirty(); }, reattn: () => { attnMask.fill(0); for (const i of propsRef.current.model.attnList) attnMask[i] = 1; dirty(); }, fit: doFit, centerOn };
    if (props.controls) props.controls.current = {
      fit: doFit,
      centerOn,
      zoomBy: (f) => {
        const k = Math.min(MAX_K, Math.max(MIN_K, view.k * f)), r = k / view.k;
        view.x = w / 2 - (w / 2 - view.x) * r; view.y = h / 2 - (h / 2 - view.y) * r; view.k = k;
        scheduleRebuild(); notifyView(); dirty();
      },
    };

    // Report the view 300 ms after pan, zoom or a centering ease settles.
    function notifyView() {
      clearTimeout(viewTimer);
      viewTimer = window.setTimeout(() => propsRef.current.onView?.([view.k, view.x, view.y]), 300);
    }

    // The band between the toolbar and the bottom strip, which float over the canvas.
    function band() {
      const box = wrap.getBoundingClientRect(), root = wrap.closest('.wg-root');
      const top = Math.max(0, (root?.querySelector('.wg-top')?.getBoundingClientRect().bottom ?? box.top) - box.top);
      const lows = [...(root?.querySelectorAll('.wg-drawer, .wg-expand, .wg-scrub-wrap, .wg-hint') ?? [])].map((e) => e.getBoundingClientRect().top - box.top);
      return { top, vh: Math.max(1, Math.min(h, ...lows) - top) };
    }

    // One engine for every motion: the loop stays alive while any tween runs. Reduced motion snaps to the end.
    function tween(key: string, dur: number, step: (e: number) => void, done?: () => void) {
      cancelTween(key);
      if (reduced || dur <= 0) { step(1); done?.(); dirty(); return; }
      tweens.push({ key, t0: performance.now(), dur, step, done });
      dirty();
    }
    function cancelTween(key: string) {
      const i = tweens.findIndex((t) => t.key === key);
      if (i >= 0) tweens.splice(i, 1);
    }
    function tickTweens(now: number) {
      if (!tweens.length) return;
      for (const tw of tweens.slice()) {
        if (!tweens.includes(tw)) continue;
        const u = Math.min(1, Math.max(0, (now - tw.t0) / tw.dur));
        tw.step(ease(u));
        if (u >= 1) { tweens.splice(tweens.indexOf(tw), 1); tw.done?.(); }
      }
    }

    function syncDim() {
      const ds = hoverSet ?? focusSet, ao = !!propsRef.current.attnOnly;
      const target = ds || ao ? 1 : 0;
      if (target) { lastDimSet = ds; lastAttnOnly = ao; }
      if (target === dimTarget) return;
      dimTarget = target;
      const from = dimA;
      tween('dim', tk.fade, (e) => { dimA = from + (target - from) * e; }, () => { if (!target) { lastDimSet = null; lastAttnOnly = false; } });
    }

    function startSettle() {
      for (let i = 0; i < n; i++) { pts[i].x = sx[i]; pts[i].y = sy[i]; }
      tween('settle', tk.settle, (e) => {
        for (let i = 0; i < n; i++) { pts[i].x = sx[i] + (lx[i] - sx[i]) * e; pts[i].y = sy[i] + (ly[i] - sy[i]) * e; }
      }, () => { settling = false; buildEdges(); dirty(); });
    }

    const dateOf = (d: number) => {
      const [y, mo, da] = model.start.split('-').map(Number);
      return new Date(Date.UTC(y, mo - 1, da + d)).toISOString().slice(0, 10);
    };
    // During playback, nodes that become active on the new day fade in instead of popping.
    function dayChanged(prev: number | null, cur: number | null) {
      if (!propsRef.current.playing || cur === null || cur === prev) return;
      const ids = model.dayNodes[dateOf(cur)];
      if (!ids) return;
      const fresh = new Set<number>();
      for (const i of ids) if (i >= 0 && i < n && windowSum(model, i, cur) > 0 && (cur === 0 || windowSum(model, i, cur - 1) === 0)) fresh.add(i);
      if (!fresh.size) return;
      appearSet = fresh;
      tween('appear', tk.appear, (e) => { appearU = e; }, () => { appearSet = NONE; appearU = 1; });
    }

    function refreshTouch(d: number) {
      touchDay = d;
      for (let i = 0; i < n; i++) {
        touch[i] = touchLevel(model, i, d);
        const ld = model.lastDay[i];
        stale[i] = ld < 0 || d - ld > STALE_DAYS ? 1 : 0;
      }
    }

    // Eases x, y and k so the node ends at the center of the band; the edge cache is rebuilt once at the end.
    function centerOn(i: number) {
      if (i < 0 || i >= n || !w || !h) return;
      const { top, vh } = band();
      const k1 = Math.min(MAX_K, Math.max(view.k, 1));
      const tx = w / 2 - (pts[i].x ?? 0) * k1, ty = top + vh / 2 - (pts[i].y ?? 0) * k1;
      const x0 = view.x, y0 = view.y, k0 = view.k;
      tween('view', tk.settle, (e) => { view.x = x0 + (tx - x0) * e; view.y = y0 + (ty - y0) * e; view.k = k0 + (k1 - k0) * e; }, () => { scheduleRebuild(); notifyView(); });
    }

    function bounds() {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of pts) {
        if (!vis(p.index)) continue;
        const x = p.x ?? 0, y = p.y ?? 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      // A vault with no node_kind notes renders here with zero nodes.
      if (!isFinite(x0)) return { x: 0, y: 0, w: 1, h: 1 };
      return { x: x0 - 30, y: y0 - 30, w: x1 - x0 + 60, h: y1 - y0 + 60 };
    }

    // Fit ignores the outer 2 percent of nodes on each side, so a few strays do not shrink the whole graph.
    function fitBounds() {
      const xs: number[] = [], ys: number[] = [];
      for (const p of pts) if (vis(p.index)) { xs.push(p.x ?? 0); ys.push(p.y ?? 0); }
      if (xs.length < 50) return bounds();
      xs.sort((a, b) => a - b); ys.sort((a, b) => a - b);
      const lo = Math.floor(xs.length * 0.02), hi = xs.length - 1 - lo;
      return { x: xs[lo] - 30, y: ys[lo] - 30, w: xs[hi] - xs[lo] + 60, h: ys[hi] - ys[lo] + 60 };
    }

    function fit() {
      if (!w || !h) return;
      const b = fitBounds();
      const { top, vh } = band();
      const k = Math.min(MAX_K, Math.max(MIN_K, Math.min(w / b.w, vh / b.h)));
      view.k = k;
      view.x = w / 2 - (b.x + b.w / 2) * k;
      view.y = top + vh / 2 - (b.y + b.h / 2) * k;
      needFit = false;
      buildEdges();
    }

    function buildEdges() {
      if (settling) return;
      const b = bounds();
      let scale = Math.min(view.k * dpr, 8);
      scale = Math.min(scale, MAX_CACHE_SIDE / b.w, MAX_CACHE_SIDE / b.h);
      const c = edges?.canvas ?? document.createElement('canvas');
      c.width = Math.max(1, Math.ceil(b.w * scale));
      c.height = Math.max(1, Math.ceil(b.h * scale));
      const g = c.getContext('2d')!;
      g.setTransform(scale, 0, 0, scale, -b.x * scale, -b.y * scale);
      g.globalAlpha = EDGE_ALPHA;
      g.strokeStyle = palette.text3;
      g.lineWidth = dpr / scale;
      g.beginPath();
      for (const [a, t] of model.links) {
        if (!vis(a) || !vis(t) || a === dragIdx || t === dragIdx) continue;
        g.moveTo(pts[a].x ?? 0, pts[a].y ?? 0);
        g.lineTo(pts[t].x ?? 0, pts[t].y ?? 0);
      }
      g.stroke();
      edges = { canvas: c, scale: scale / dpr, x: b.x, y: b.y, w: b.w, h: b.h };
    }

    // Rebuild after a gesture ends, and only when the zoom moved more than 1.5x from the cached scale.
    function scheduleRebuild() {
      clearTimeout(settle);
      settle = window.setTimeout(() => {
        if (!edges) return;
        const ratio = view.k / edges.scale;
        if (ratio > 1.5 || ratio < 1 / 1.5) { buildEdges(); dirty(); }
      }, 120);
    }

    function setFocusSet() {
      const f = propsRef.current.focus;
      if (f === null || f < 0 || f >= n) { focusSet = null; return; }
      focusSet = new Uint8Array(n);
      focusSet[f] = 1;
      for (const t of neighborsOf(model, f)) focusSet[t] = 2;
    }

    function directEdges() {
      ctx.globalAlpha = EDGE_ALPHA * (1 - 0.7 * dimA);
      ctx.strokeStyle = palette.text3;
      ctx.lineWidth = 1 / view.k;
      ctx.beginPath();
      for (const [a, t] of model.links) {
        if (!vis(a) || !vis(t)) continue;
        ctx.moveTo(pts[a].x ?? 0, pts[a].y ?? 0);
        ctx.lineTo(pts[t].x ?? 0, pts[t].y ?? 0);
      }
      ctx.stroke();
    }

    function frame() {
      raf = 0;
      if (!isDirty) return;
      isDirty = false;
      const t0 = performance.now();
      tickTweens(t0);
      const { day, live, focus } = propsRef.current;
      const dref = day ?? model.days - 1;
      if (dref !== touchDay) refreshTouch(dref);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.setTransform(dpr * view.k, 0, 0, dpr * view.k, dpr * view.x, dpr * view.y);
      const dimOn = dimA > 0;
      const ds = dimOn ? lastDimSet : null;
      const dimAttn = dimOn && lastAttnOnly;
      const pulse = reduced ? 0.6 : 0.5 + 0.5 * Math.sin(t0 / 450);

      if (settling) directEdges();
      else if (edges) {
        ctx.globalAlpha = 1 - 0.7 * dimA;
        ctx.drawImage(edges.canvas, edges.x, edges.y, edges.w, edges.h);
      }

      // Per-node radius and alpha bucket: 0 stale, 1 idle, 2 active, 3 to 5 the same faded by the dim set, 6 appearing, 7 off screen.
      const vx0 = -view.x / view.k, vy0 = -view.y / view.k, vx1 = (w - view.x) / view.k, vy1 = (h - view.y) / view.k;
      bcount.fill(0);
      for (let i = 0; i < n; i++) {
        const count = day === null ? model.n14[i] : windowSum(model, i, day);
        const r = radiusFor(count);
        rad[i] = r;
        const x = pts[i].x ?? 0, y = pts[i].y ?? 0;
        let b = OFF;
        if (vis(i) && !(x + r < vx0 || x - r > vx1 || y + r < vy0 || y - r > vy1)) {
          const base = count > 0 ? 2 : stale[i] ? 0 : 1;
          b = appearSet.has(i) ? 6 : (dimOn && ((dimAttn && !attnMask[i]) || (ds && !ds[i])) ? 3 : 0) + base;
        }
        bucket[i] = b;
        bcount[b]++;
      }
      const baseA = [tk.stale, 0.45, 0.95];
      for (let b = 0; b < 6; b++) {
        if (!bcount[b]) continue;
        const a0 = baseA[b % 3];
        ctx.globalAlpha = b < 3 ? a0 : a0 + (DIMMED_ALPHA - a0) * dimA;
        for (let kd = 0; kd < kindLists.length; kd++) {
          ctx.fillStyle = palette.kinds[kd];
          ctx.beginPath();
          for (const i of kindLists[kd]) {
            if (bucket[i] !== b) continue;
            const x = pts[i].x ?? 0, y = pts[i].y ?? 0;
            ctx.moveTo(x + rad[i], y);
            ctx.arc(x, y, rad[i], 0, Math.PI * 2);
          }
          ctx.fill();
        }
      }
      if (bcount[6]) {
        ctx.globalAlpha = 0.95 * appearU;
        for (const i of appearSet) {
          if (bucket[i] !== 6) continue;
          ctx.fillStyle = palette.kinds[model.nodes[i].kindIdx];
          ctx.beginPath();
          ctx.arc(pts[i].x ?? 0, pts[i].y ?? 0, rad[i], 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Only the CSR range of the focused, hovered and dragged nodes is walked, never the whole edge list.
      if (focus !== null && focusSet && focus !== dragIdx) { const c = palette.kinds[model.nodes[focus].kindIdx]; spokes(focus, c, 0.7); arrows(focus, c, 0.85); }
      if (hover !== null && hover !== focus && hover !== dragIdx) { spokes(hover, palette.text, 0.6); arrows(hover, palette.text, 0.8); }
      if (dragIdx >= 0) spokes(dragIdx, palette.text, 0.6);

      // Glow: 24h strong, 7d faint, live strong and pulsing. Strengths come from tokens; touch levels are cached per day.
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < n; i++) {
        const b = bucket[i];
        const isLive = live.has(i), tl = touch[i];
        if (b === OFF || (!tl && !isLive)) continue;
        const r = rad[i];
        const s = isLive ? r * (3.5 + pulse) : tl === 2 ? r * 3 : r * 2.6;
        const f = b === 6 ? appearU : b >= 3 ? 1 - dimA : 1;
        const a = (isLive ? 0.5 + 0.4 * pulse : tl === 2 ? tk.g24 : tk.g7) * (isLive ? 1 : f);
        if (a < 0.01) continue;
        ctx.globalAlpha = a;
        ctx.drawImage(sprites[model.nodes[i].kindIdx], (pts[i].x ?? 0) - s, (pts[i].y ?? 0) - s, s * 2, s * 2);
      }
      ctx.globalCompositeOperation = 'source-over';

      // Attention rings share one pulse phase; the selection ring is a steady outline on the focus node.
      let attnVis = 0;
      const pulseOn = tk.pulse > 0 && !reduced;
      const attnList = propsRef.current.model.attnList;
      if (attnList.length) {
        ctx.lineWidth = tk.ringW / view.k;
        ctx.strokeStyle = palette.attn;
        ctx.globalAlpha = pulseOn ? 0.45 + 0.55 * (0.5 + 0.5 * Math.sin((2 * Math.PI * (t0 % tk.pulse)) / tk.pulse)) : 0.9;
        ctx.beginPath();
        for (const i of attnList) {
          if (bucket[i] === OFF) continue;
          attnVis++;
          const x = pts[i].x ?? 0, y = pts[i].y ?? 0, rr = rad[i] + 2 / view.k;
          ctx.moveTo(x + rr, y);
          ctx.arc(x, y, rr, 0, Math.PI * 2);
        }
        ctx.stroke();
      }
      if (focus !== null && focus >= 0 && focus < n && bucket[focus] !== OFF) {
        ctx.lineWidth = tk.ringW / view.k;
        ctx.strokeStyle = palette.text;
        ctx.globalAlpha = 0.95;
        ctx.beginPath();
        ctx.arc(pts[focus].x ?? 0, pts[focus].y ?? 0, rad[focus] + 3 / view.k, 0, Math.PI * 2);
        ctx.stroke();
      }

      drawLabels(focus, live);
      ctx.globalAlpha = 1;
      if (perf) {
        const st = (window as unknown as { __wgStats: { frames: number; lastDrawMs: number } }).__wgStats;
        st.frames++;
        st.lastDrawMs = performance.now() - t0;
      }
      // The loop runs only for tweens, live nodes, playback, or visible attention pulses; otherwise it idles.
      if (tweens.length > 0 || (!reduced && (live.size > 0 || propsRef.current.playing))) dirty();
      // The attention pulse is slow, so it redraws at about 12 Hz instead of every frame.
      else if (attnVis > 0 && pulseOn && !pulseTimer) pulseTimer = window.setTimeout(() => { pulseTimer = 0; dirty(); }, 80);
    }

    function spokes(i: number, color: string, alpha: number) {
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2 / view.k;
      ctx.beginPath();
      for (const t of neighborsOf(model, i)) {
        if (!vis(t)) continue;
        ctx.moveTo(pts[i].x ?? 0, pts[i].y ?? 0);
        ctx.lineTo(pts[t].x ?? 0, pts[t].y ?? 0);
      }
      ctx.stroke();
    }

    // Heads sit 70% along each edge of the node: outgoing edges point away from it, incoming ones toward it, mutual links both ways.
    function arrows(i: number, color: string, alpha: number) {
      if (view.k < 0.5) return;
      const sz = 6 / view.k, px = pts[i].x ?? 0, py = pts[i].y ?? 0;
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.beginPath();
      const head = (ax: number, ay: number, bx: number, by: number) => {
        const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
        if (len < sz * 2) return;
        const ux = dx / len, uy = dy / len, cx = ax + dx * 0.7, cy = ay + dy * 0.7;
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx - ux * sz - uy * sz * 0.5, cy - uy * sz + ux * sz * 0.5);
        ctx.lineTo(cx - ux * sz + uy * sz * 0.5, cy - uy * sz - ux * sz * 0.5);
        ctx.closePath();
      };
      for (const t of model.out[i]) if (vis(t)) head(px, py, pts[t].x ?? 0, pts[t].y ?? 0);
      for (const t of model.inn[i]) if (vis(t)) head(pts[t].x ?? 0, pts[t].y ?? 0, px, py);
      ctx.fill();
    }

    // Labels are drawn in screen space so their size stays at --fs-meta whatever the zoom.
    function drawLabels(focus: number | null, live: Set<number>) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.font = `${labelPx}px ${fontFamily}`;
      ctx.textBaseline = 'middle';
      ctx.fillStyle = palette.text;
      const picked: number[] = [];
      const seen = new Set<number>();
      const add = (i: number) => { if (!seen.has(i) && bucket[i] !== OFF) { seen.add(i); picked.push(i); } };
      if (focus !== null) add(focus);
      if (hover !== null) add(hover);
      live.forEach(add);
      const must = picked.length;
      for (const i of propsRef.current.model.attnList) add(i);
      if (focus !== null) for (const t of neighborsOf(model, focus)) add(t);
      let top = 0;
      for (const i of byDegree) if (bucket[i] !== OFF && top++ < TOP_HUBS) add(i);
      if (view.k >= ZOOM_LABELS) for (const i of byDegree) if (LABEL_KINDS.has(model.nodes[i].kind)) add(i);
      const used: number[][] = [];
      for (const [pi, i] of picked.entries()) {
        const sx = (pts[i].x ?? 0) * view.k + view.x + rad[i] * view.k + 4;
        const sy = (pts[i].y ?? 0) * view.k + view.y;
        const title = model.nodes[i].title;
        const text = title.length > LABEL_MAX ? `${title.slice(0, LABEL_MAX - 1)}…` : title;
        const tw = ctx.measureText(text).width;
        const r0 = [sx, sy - labelPx / 2, sx + tw, sy + labelPx / 2];
        const pinned = pi < must;
        if (!pinned && used.some((u) => r0[0] < u[2] && r0[2] > u[0] && r0[1] < u[3] && r0[3] > u[1])) continue;
        used.push(r0);
        ctx.fillText(text, sx, sy);
      }
    }

    function resize() {
      const rect = wrap.getBoundingClientRect();
      w = Math.max(0, Math.floor(rect.width));
      h = Math.max(0, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      if (needFit) {
        const iv = propsRef.current.initialView;
        // The saved view also survives a rebuild when a poll brings new data.
        if (iv && w && h) { [view.k, view.x, view.y] = iv; needFit = false; buildEdges(); } else fit();
      }
      if (pendingSettle && w && h && !needFit) { pendingSettle = false; startSettle(); }
      dirty();
    }

    function readStyle() {
      const cs = getComputedStyle(canvas);
      fontFamily = cs.fontFamily || 'sans-serif';
      labelPx = Math.max(11.5, parseFloat(cssVar('--fs-meta')) || 12.5);
      const num = (name: string, fb: number) => { const v = parseFloat(cssVar(name)); return Number.isFinite(v) ? v : fb; };
      tk = {
        settle: num('--dur-settle', 600), fade: num('--wg-fade-ms', 200), appear: num('--wg-appear-ms', 160), pulse: num('--wg-attn-pulse', 2400),
        g24: num('--wg-glow-24h', 0.5), g7: num('--wg-glow-7d', 0.22), stale: num('--wg-stale-a', 0.3), ringW: num('--wg-ring-w', 2),
      };
    }

    // Pointer handling: wheel zooms at the cursor, drag pans, a click without movement focuses.
    function local(e: { clientX: number; clientY: number }) {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    // Linear scan over visible nodes: 757 distance checks, and masked nodes can never shadow a visible one.
    function hit(px: number, py: number): number | null {
      const wx = (px - view.x) / view.k, wy = (py - view.y) / view.k;
      let best = -1, bd = Infinity;
      for (let i = 0; i < n; i++) {
        if (!vis(i)) continue;
        const d = Math.hypot((pts[i].x ?? 0) - wx, (pts[i].y ?? 0) - wy) - Math.max(rad[i], 6 / view.k);
        if (d < 4 / view.k && d < bd) { bd = d; best = i; }
      }
      return best < 0 ? null : best;
    }
    function setHover(i: number | null) {
      if (i === hover) return;
      hover = i;
      hoverSet = null;
      if (i !== null) {
        hoverSet = new Uint8Array(n);
        hoverSet[i] = 1;
        for (const t of neighborsOf(model, i)) hoverSet[t] = 2;
      }
      syncDim();
      if (!drag?.node) canvas.style.cursor = i === null ? 'default' : 'pointer';
      propsRef.current.onHover?.(i);
      dirty();
    }
    // Hover is resolved at most once per frame.
    function queueHover() {
      if (hraf) return;
      hraf = requestAnimationFrame(() => { hraf = 0; if (ptr && !drag) setHover(hit(ptr.x, ptr.y)); });
    }
    // A dragged node pins in place; only its neighbors relax, in a throwaway simulation of the neighborhood.
    function relax(i: number) {
      const ids = [...new Set(neighborsOf(model, i))].filter((t) => t !== i && vis(t));
      const mk = (j: number) => ({ j, x: pts[j].x ?? 0, y: pts[j].y ?? 0, fx: null as number | null, fy: null as number | null });
      const hub = mk(i);
      hub.fx = hub.x; hub.fy = hub.y;
      const nodes = [hub, ...ids.map(mk)];
      forceSimulation(nodes)
        .force('link', forceLink(nodes.slice(1).map((t) => ({ source: hub, target: t }))).distance(30).strength(0.15))
        .force('collide', forceCollide<(typeof nodes)[number]>((d) => radiusFor(model.n14[d.j]) + 1))
        .alpha(0.3).stop().tick(20);
      for (const d of nodes) { pts[d.j].x = d.x; pts[d.j].y = d.y; }
      pts[i].fx = hub.x; pts[i].fy = hub.y;
    }
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = local(e);
      const f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      const k = Math.min(MAX_K, Math.max(MIN_K, view.k * f));
      const r = k / view.k;
      view.x = p.x - (p.x - view.x) * r;
      view.y = p.y - (p.y - view.y) * r;
      view.k = k;
      cancelTween('view');
      scheduleRebuild();
      notifyView();
      dirty();
    };
    let drag: { x: number; y: number; vx: number; vy: number; moved: boolean; node: number | null; gx: number; gy: number } | null = null;
    const onDown = (e: PointerEvent) => {
      const p = local(e);
      const node = hit(p.x, p.y);
      cancelTween('view');
      drag = { x: p.x, y: p.y, vx: view.x, vy: view.y, moved: false, node, gx: node === null ? 0 : (pts[node].x ?? 0) - (p.x - view.x) / view.k, gy: node === null ? 0 : (pts[node].y ?? 0) - (p.y - view.y) / view.k };
      canvas.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      const p = local(e);
      ptr = p;
      if (!drag) { queueHover(); return; }
      const dx = p.x - drag.x, dy = p.y - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) > 3) {
        drag.moved = true;
        canvas.style.cursor = 'grabbing';
        if (drag.node !== null) { dragIdx = drag.node; buildEdges(); } // cache now omits the dragged node's edges
      }
      if (!drag.moved) return;
      if (drag.node === null) { view.x = drag.vx + dx; view.y = drag.vy + dy; scheduleRebuild(); notifyView(); }
      else { pts[drag.node].x = (p.x - view.x) / view.k + drag.gx; pts[drag.node].y = (p.y - view.y) / view.k + drag.gy; }
      dirty();
    };
    const onUp = (e: PointerEvent) => {
      const d = drag;
      drag = null;
      if (!d) return;
      const p = local(e);
      if (d.moved && d.node !== null) { relax(d.node); dragIdx = -1; buildEdges(); }
      else if (!d.moved) propsRef.current.onFocus(hit(p.x, p.y));
      canvas.style.cursor = 'default';
      hover = null; // force a fresh resolve so the cursor and dimming reflect the new position
      setHover(hit(p.x, p.y));
      dirty();
    };
    const onDbl = (e: MouseEvent) => {
      const p = local(e), i = hit(p.x, p.y);
      if (i !== null) propsRef.current.onOpen(i);
    };
    const onLeave = () => { ptr = null; if (!drag) setHover(null); };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointerleave', onLeave);
    canvas.addEventListener('dblclick', onDbl);

    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    const mo = new MutationObserver(() => {
      palette = readPalette(model);
      sprites = palette.kinds.map(makeSprite);
      readStyle();
      buildEdges();
      dirty();
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    readStyle();
    setFocusSet();
    resize();

    return () => {
      cancelAnimationFrame(raf); clearTimeout(pulseTimer);
      cancelAnimationFrame(hraf);
      clearTimeout(settle);
      clearTimeout(viewTimer);
      tweens.length = 0;
      ro.disconnect();
      mo.disconnect();
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('dblclick', onDbl);
      api.current = null;
      sim.stop();
    };
  }, [props.model.nodes]); // eslint-disable-line react-hooks/exhaustive-deps -- a refetch with the same layout keeps nodes, so it must not restart the layout

  useEffect(() => { api.current?.reattn(); }, [props.model.attnList]);

  useEffect(() => { api.current?.remask(); }, [props.mask]);

  useEffect(() => {
    if (lastKey.current === props.fitKey) return;
    lastKey.current = props.fitKey;
    api.current?.fit();
  }, [props.fitKey]);

  useEffect(() => {
    if (!props.center || props.center.nonce === lastNonce.current) return;
    lastNonce.current = props.center.nonce;
    api.current?.centerOn(props.center.idx);
  }, [props.center]);

  useEffect(() => {
    api.current?.refocus();
    api.current?.dirty();
  }, [props.day, props.live, props.focus, props.attnOnly]);

  useEffect(() => {
    api.current?.dayChanged(prevDay.current, props.day);
    prevDay.current = props.day;
  }, [props.day]);

  useEffect(() => { api.current?.dirty(); }, [props.playing]);

  return (
    <div ref={wrapRef} style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
      <canvas ref={canvasRef} role="img" aria-label={`Work graph, ${props.model.nodes.length} notes and ${props.model.links.length} links`} style={{ display: 'block', touchAction: 'none' }} />
    </div>
  );
}
