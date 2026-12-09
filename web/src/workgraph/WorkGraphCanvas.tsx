import { useEffect, useRef } from 'react';
import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, type Simulation, type SimulationNodeDatum } from 'd3-force';
import { varFor, windowSum, radiusFor, neighborsOf, type GraphModel } from './model';

export interface WorkGraphCanvasProps {
  model: GraphModel;
  /** Day index into the payload range, or null for "now" (the 14-day count from the payload). */
  day: number | null;
  live: Set<number>;
  focus: number | null;
  onFocus: (i: number | null) => void;
  /** Filled with zoom controls for the toolbar buttons. */
  controls?: { current: GraphControls | null };
}

export interface GraphControls { zoomBy: (f: number) => void; fit: () => void }

interface Pt extends SimulationNodeDatum { index: number }
interface Palette { kinds: string[]; text: string; text3: string }
interface EdgeCache { canvas: HTMLCanvasElement; scale: number; x: number; y: number; w: number; h: number }

const MIN_K = 0.05;
const MAX_K = 6;
const TICKS = 300;
const LABEL_MAX = 36;
const LABEL_KINDS = new Set(['hub', 'customer', 'project']);
const EDGE_ALPHA = 0.1;
const MAX_CACHE_SIDE = 4096;
const GLOW = 64;

const cssVar = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || 'gray';

function readPalette(model: GraphModel): Palette {
  return { kinds: model.kinds.map((k) => cssVar(varFor(k))), text: cssVar('--text-primary'), text3: cssVar('--text-3') };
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
  const api = useRef<{ dirty: () => void; refocus: () => void } | null>(null);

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
    let raf = 0, isDirty = false, hover: number | null = null;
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
    const sim: Simulation<Pt, undefined> = forceSimulation(pts)
      .force('link', forceLink<Pt, { source: number; target: number }>(model.links.map(([source, target]) => ({ source, target }))).distance(30).strength(0.08))
      .force('charge', forceManyBody<Pt>().strength(-40).distanceMax(400))
      .force('center', forceCenter(0, 0))
      .force('collide', forceCollide<Pt>((d) => radiusFor(model.n14[d.index]) + 1))
      .stop();
    sim.tick(TICKS);

    const rad = new Float32Array(n);
    const bucket = new Uint8Array(n);
    const kindLists: number[][] = model.kinds.map(() => []);
    model.nodes.forEach((node, i) => kindLists[node.kindIdx]?.push(i));
    const rank = model.nodes.map((node) => (node.kind === 'hub' ? 2 : node.kind === 'project' ? 1 : 0));
    let focusSet: Uint8Array | null = null;

    const dirty = () => {
      isDirty = true;
      if (!raf) raf = requestAnimationFrame(frame);
    };
    api.current = { dirty, refocus: () => setFocusSet() };
    if (props.controls) props.controls.current = {
      fit: () => { fit(); dirty(); },
      zoomBy: (f) => {
        const k = Math.min(MAX_K, Math.max(MIN_K, view.k * f)), r = k / view.k;
        view.x = w / 2 - (w / 2 - view.x) * r; view.y = h / 2 - (h / 2 - view.y) * r; view.k = k;
        scheduleRebuild(); dirty();
      },
    };

    function bounds() {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of pts) {
        const x = p.x ?? 0, y = p.y ?? 0;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      // A vault with no node_kind notes renders here with zero nodes.
      if (!isFinite(x0)) return { x: 0, y: 0, w: 1, h: 1 };
      return { x: x0 - 30, y: y0 - 30, w: x1 - x0 + 60, h: y1 - y0 + 60 };
    }

    function fit() {
      if (!w || !h) return;
      const b = bounds();
      // Fit into the band between the toolbar and the year strip, which float over the canvas.
      const box = wrap.getBoundingClientRect(), root = wrap.closest('.wg-root');
      const top = Math.max(0, (root?.querySelector('.wg-top')?.getBoundingClientRect().bottom ?? box.top) - box.top);
      const lows = [...(root?.querySelectorAll('.wg-drawer, .wg-expand, .wg-scrub-wrap') ?? [])].map((e) => e.getBoundingClientRect().top - box.top);
      const vh = Math.max(1, Math.min(h, ...lows) - top);
      const k = Math.min(MAX_K, Math.max(MIN_K, Math.min(w / b.w, vh / b.h)));
      view.k = k;
      view.x = w / 2 - (b.x + b.w / 2) * k;
      view.y = top + vh / 2 - (b.y + b.h / 2) * k;
      needFit = false;
      buildEdges();
    }

    function buildEdges() {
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

    function frame() {
      raf = 0;
      if (!isDirty) return;
      isDirty = false;
      const t0 = performance.now();
      const { day, live, focus } = propsRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.setTransform(dpr * view.k, 0, 0, dpr * view.k, dpr * view.x, dpr * view.y);
      const pulse = reduced ? 0.6 : 0.5 + 0.5 * Math.sin(performance.now() / 450);

      if (edges) {
        ctx.globalAlpha = focusSet ? 0.3 : 1;
        ctx.drawImage(edges.canvas, edges.x, edges.y, edges.w, edges.h);
      }

      // Per-node radius and alpha bucket: 0 faded by focus, 1 idle, 2 active, 3 off screen.
      const vx0 = -view.x / view.k, vy0 = -view.y / view.k, vx1 = (w - view.x) / view.k, vy1 = (h - view.y) / view.k;
      for (let i = 0; i < n; i++) {
        const count = day === null ? model.n14[i] : windowSum(model, i, day);
        const r = radiusFor(count);
        rad[i] = r;
        const x = pts[i].x ?? 0, y = pts[i].y ?? 0;
        if (x + r < vx0 || x - r > vx1 || y + r < vy0 || y - r > vy1) { bucket[i] = 3; continue; }
        bucket[i] = focusSet && !focusSet[i] ? 0 : count > 0 ? 2 : 1;
      }
      const alphas = [0.08, 0.45, 0.95];
      for (let b = 0; b < 3; b++) {
        ctx.globalAlpha = alphas[b];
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

      if (focus !== null && focusSet) {
        ctx.globalAlpha = 0.7;
        ctx.strokeStyle = palette.kinds[model.nodes[focus].kindIdx];
        ctx.lineWidth = 1.2 / view.k;
        ctx.beginPath();
        for (const t of neighborsOf(model, focus)) {
          ctx.moveTo(pts[focus].x ?? 0, pts[focus].y ?? 0);
          ctx.lineTo(pts[t].x ?? 0, pts[t].y ?? 0);
        }
        ctx.stroke();
      }

      // Glow: faint for nodes with activity in the window, strong and pulsing for live ones.
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < n; i++) {
        const isLive = live.has(i);
        if (bucket[i] === 3 || (bucket[i] !== 2 && !isLive)) continue;
        const r = rad[i];
        const s = isLive ? r * (3.5 + pulse) : r * 2.6;
        ctx.globalAlpha = isLive ? 0.5 + 0.4 * pulse : 0.16;
        ctx.drawImage(sprites[model.nodes[i].kindIdx], (pts[i].x ?? 0) - s, (pts[i].y ?? 0) - s, s * 2, s * 2);
      }
      ctx.globalCompositeOperation = 'source-over';

      drawLabels(focus, live);
      ctx.globalAlpha = 1;
      if (perf) {
        const st = (window as unknown as { __wgStats: { frames: number; lastDrawMs: number } }).__wgStats;
        st.frames++;
        st.lastDrawMs = performance.now() - t0;
      }
      if (live.size > 0 && !reduced) dirty();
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
      const add = (i: number) => { if (!seen.has(i) && bucket[i] !== 3) { seen.add(i); picked.push(i); } };
      if (focus !== null) add(focus);
      if (hover !== null) add(hover);
      live.forEach(add);
      if (focus !== null) for (const t of neighborsOf(model, focus)) add(t);
      const big: number[] = [];
      if (focus === null) for (let i = 0; i < n; i++) if (LABEL_KINDS.has(model.nodes[i].kind) && bucket[i] !== 3 && !seen.has(i)) big.push(i);
      big.sort((a, b) => rank[b] - rank[a] || rad[b] - rad[a]);
      for (const i of big) add(i);
      const used: number[][] = [];
      for (const i of picked.slice(0, 300)) {
        const sx = (pts[i].x ?? 0) * view.k + view.x + rad[i] * view.k + 4;
        const sy = (pts[i].y ?? 0) * view.k + view.y;
        const title = model.nodes[i].title;
        const text = title.length > LABEL_MAX ? `${title.slice(0, LABEL_MAX - 1)}…` : title;
        const tw = ctx.measureText(text).width;
        const r0 = [sx, sy - labelPx / 2, sx + tw, sy + labelPx / 2];
        const must = i === focus || i === hover || live.has(i);
        if (!must && used.some((u) => r0[0] < u[2] && r0[2] > u[0] && r0[1] < u[3] && r0[3] > u[1])) continue;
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
      if (needFit) fit();
      dirty();
    }

    function readStyle() {
      const cs = getComputedStyle(canvas);
      fontFamily = cs.fontFamily || 'sans-serif';
      labelPx = Math.max(11.5, parseFloat(cssVar('--fs-meta')) || 12.5);
    }

    // Pointer handling: wheel zooms at the cursor, drag pans, a click without movement focuses.
    function local(e: { clientX: number; clientY: number }) {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    function hit(px: number, py: number): number | null {
      const wx = (px - view.x) / view.k, wy = (py - view.y) / view.k;
      const found = sim.find(wx, wy, 14 / view.k);
      if (!found) return null;
      const d = Math.hypot((found.x ?? 0) - wx, (found.y ?? 0) - wy);
      return d <= Math.max(rad[found.index], 6 / view.k) + 4 / view.k ? found.index : null;
    }
    function setHover(i: number | null) {
      if (i === hover) return;
      hover = i;
      canvas.style.cursor = i === null ? 'default' : 'pointer';
      dirty();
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
      scheduleRebuild();
      dirty();
    };
    let drag: { x: number; y: number; vx: number; vy: number; moved: boolean } | null = null;
    const onDown = (e: PointerEvent) => {
      const p = local(e);
      drag = { x: p.x, y: p.y, vx: view.x, vy: view.y, moved: false };
      canvas.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      const p = local(e);
      if (drag) {
        const dx = p.x - drag.x, dy = p.y - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) > 3) { drag.moved = true; canvas.style.cursor = 'grabbing'; }
        if (drag.moved) { view.x = drag.vx + dx; view.y = drag.vy + dy; scheduleRebuild(); dirty(); }
        return;
      }
      setHover(hit(p.x, p.y));
    };
    const onUp = (e: PointerEvent) => {
      const d = drag;
      drag = null;
      if (!d) return;
      const p = local(e);
      canvas.style.cursor = 'default';
      if (!d.moved) propsRef.current.onFocus(hit(p.x, p.y));
      setHover(hit(p.x, p.y));
    };
    const onLeave = () => { if (!drag) setHover(null); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && propsRef.current.focus !== null) propsRef.current.onFocus(null); };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointerleave', onLeave);
    window.addEventListener('keydown', onKey);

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
      cancelAnimationFrame(raf);
      clearTimeout(settle);
      ro.disconnect();
      mo.disconnect();
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('keydown', onKey);
      api.current = null;
      sim.stop();
    };
  }, [props.model]);

  useEffect(() => {
    api.current?.refocus();
    api.current?.dirty();
  }, [props.day, props.live, props.focus]);

  return (
    <div ref={wrapRef} style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}>
      <canvas ref={canvasRef} role="img" aria-label={`Work graph, ${props.model.nodes.length} notes and ${props.model.links.length} links`} style={{ display: 'block', touchAction: 'none' }} />
    </div>
  );
}
