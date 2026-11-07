import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { DUCK_H, DUCK_W, INSET, SINK, flyIn, nextLeg, sample, takeoff, type Leg, type Pose } from './duckPlan';
import { colorOf, useProjects } from '../projects/projects';
import { inFolder } from '../projects/folder';
import { packHref, useBird, usePackKey } from '../themes/applyTheme';
import { parseMascot, stampMascot } from './cleanSvg';
import { MAGPIE } from './magpie';

/** Rubber-duck yellow, for chats outside any colored project. A theme pack can change it with --mascot-default. */
export const DUCK_YELLOW = 'var(--mascot-default, #ffd23f)';

/** A theme pack's mascot.svg, drawn on the same 32 x 28 grid with the duck's part classes. `{id}` in it is made unique per copy.
 *  It is parsed as XML and cut down to the shared allowlist before it is drawn. Only the latest key is kept. */
let latest: { key: string; p: Promise<SVGSVGElement | null> } | null = null;
const loadMascot = (key: string) => {
  if (latest?.key !== key) {
    latest = { key, p: fetch(packHref(key, 'mascot.svg'))
      .then((r) => (r.status === 200 ? r.text() : ''))
      .then((t) => (t ? parseMascot(t) : null))
      .catch(() => null) };
  }
  return latest.p;
};

/** Orange and coral ducks get a yellow bill so it still shows. */
const billFor = (swatch: string | null | undefined) => (swatch === 'orange' || swatch === 'coral' ? '#ffd86b' : '#ff9a2e');

function useThemeMascot() {
  const key = usePackKey();
  const [loaded, setLoaded] = useState<{ key: string; svg: SVGSVGElement | null } | null>(null);
  useEffect(() => {
    if (!key) return;
    let stale = false;
    void loadMascot(key).then((svg) => { if (!stale) setLoaded({ key, svg }); });
    return () => { stale = true; };
  }, [key]);
  return key && loaded?.key === key ? loaded.svg : null;
}

/** The duck, facing right, on a 32 x 28 grid with its feet on the bottom edge.
 *  Drawn soft and shaded: real duck shape and feathers, cute face. */
export function DuckArt({ color, swatch, className, waddle = false }: { color: string; swatch?: string | null; className?: string; waddle?: boolean }) {
  const id = useId().replace(/:/g, '');
  const mascot = useThemeMascot();
  const bird = useBird();
  const packArt = bird === 'pack' ? mascot : null;
  const art = bird === 'magpie' ? MAGPIE : null;
  const holder = useRef<SVGSVGElement>(null);
  useLayoutEffect(() => { if (packArt && holder.current) holder.current.replaceChildren(...stampMascot(packArt, id)); }, [packArt, id]);
  // A magpie outside any colored project takes the theme's Carl color for its wing.
  const fill = art === MAGPIE && color === DUCK_YELLOW ? `var(--carl, ${color})` : color;
  const svgProps = { viewBox: '0 0 32 28', className: `duck-svg ${className ?? ''}${art === MAGPIE ? ' duck-magpie' : ''}${waddle ? ' duck-waddling' : ''}`, style: { '--duck': fill, '--bill': billFor(swatch) } as CSSProperties, 'aria-hidden': true };
  if (packArt) return <svg {...svgProps} ref={holder} />;
  if (art) return <svg {...svgProps} dangerouslySetInnerHTML={{ __html: art.replaceAll('{id}', id) }} />;
  const body = `url(#${id}b)`;
  return (
    <svg {...svgProps}>
      <defs>
        <linearGradient id={`${id}b`} gradientUnits="userSpaceOnUse" x1="0" y1="2" x2="0" y2="26">
          <stop offset="0" style={{ stopColor: 'color-mix(in oklab, var(--duck) 72%, #fff)' }} />
          <stop offset="0.5" style={{ stopColor: 'var(--duck)' }} />
          <stop offset="1" style={{ stopColor: 'color-mix(in oklab, var(--duck) 78%, #4a2c00)' }} />
        </linearGradient>
        <linearGradient id={`${id}w`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" style={{ stopColor: 'color-mix(in oklab, var(--duck) 84%, #4a2c00)' }} />
          <stop offset="1" style={{ stopColor: 'color-mix(in oklab, var(--duck) 64%, #3a2000)' }} />
        </linearGradient>
      </defs>
      <g className="duck-rock">
        <g className="duck-feet">
          <g className="duck-foot duck-foot-b"><path d="M17.4 23.8v2.5" /><path d="M15.2 27.5l2.2-1.3 2.4 1.3q-2.3.7-4.6 0z" /></g>
          <g className="duck-foot duck-foot-a"><path d="M13 24v2.3" /><path d="M10.8 27.5l2.2-1.3 2.4 1.3q-2.3.7-4.6 0z" /></g>
        </g>
        <g className="duck-tail">
          <path fill={body} d="M7.2 17.4C5.2 16.8 3.4 15.2 2.4 12.6c1.4.5 2.4.4 3.2.9-.2-.9 0-1.6.4-2.2.8 1.4 2 2.6 3.8 3.4z" />
          <path className="duck-line" d="M3.6 13.4c1 1.2 2.2 2 3.4 2.6M5.8 12c.6 1.4 1.6 2.4 2.8 3.1" />
        </g>
        <path fill={body} d="M5 17.6c0-3.6 3.6-5 8.2-4.7 3.8.2 6 1.6 8.6 1.4 3.6-.3 5.6 2.2 5 5.2-.8 3.8-5 5.8-11 5.8-6.2 0-10.8-3.2-10.8-7.7z" />
        <path className="duck-breast" d="M22.6 18.2c.8.4 1.4.4 2 .1M22.2 20.4c.9.4 1.6.4 2.3 0M20.6 22.4c.9.3 1.6.3 2.3-.1" />
        <ellipse className="duck-shine" cx="11.2" cy="14.4" rx="3.4" ry="0.9" transform="rotate(-6 11.2 14.4)" />
        <g className="duck-wing">
          <path fill={`url(#${id}w)`} d="M20 16.8c-2.6-1.6-8-1.8-12 .2-.9.5-1.6.6-2.4.7 2.2 2.6 6.6 4.4 10.6 3.8 2.4-.4 3.9-2.2 3.8-4.7z" />
          <path className="duck-speculum" d="M9.4 18.6c1.6.9 3.4 1.3 5.2 1.3" />
          <path className="duck-line" d="M8 17.4c1.8.2 3.6 0 5.2-.6M10.6 16.4c1.8.4 3.6.4 5.4-.2M6.6 18c2.2 1.4 5 2.2 7.6 2.2" />
        </g>
        <g className="duck-head">
          <path fill={body} d="M20.6 3.4c.2-1.5 1.8-2 2.6-1.1-1 .1-1.4.6-1.2 1.2z" />
          <path fill={body} d="M18.8 15.4c-.6-2.4-.6-4-.4-5.4l7.4.6c-.4 1.6-.6 3 0 4.6z" />
          <circle fill={body} cx="22" cy="8.8" r="6" />
          <path className="duck-cap" d="M16.4 7.4c.8-3 3.2-4.6 5.8-4.6 2.4 0 4.4 1.4 5.2 3.6-3.4-1-7.6-.6-11 1z" />
          <circle className="duck-cheek" cx="23.8" cy="11.4" r="1.4" />
          <g className="duck-eye">
            <ellipse cx="23.6" cy="8.2" rx="1.3" ry="1.5" fill="#1f1a17" />
            <circle cx="24.05" cy="7.65" r="0.48" fill="#fff" />
            <circle cx="23.2" cy="8.9" r="0.22" fill="#fff" opacity="0.7" />
          </g>
          <path className="duck-bill" d="M26.8 8.8c1.8-.5 3.8-.4 4.9.4.5.4.4 1-.2 1.3-1.4.6-3.4.8-4.8.5-.4-.7-.4-1.5.1-2.2z" />
          <path className="duck-nail" d="M31.2 9.1c.4.2.6.6.5 1-.1.2-.3.3-.5.4.2-.5.2-.9 0-1.4z" />
          <path className="duck-mouth" d="M27 10.1c1.5.2 3 .1 4.4-.3" />
          <circle className="duck-nostril" cx="28.4" cy="9.3" r="0.22" />
        </g>
      </g>
    </svg>
  );
}

/** The project's duck, by its swatch name or hex color. */
export function useDuckColor(cwd: string | undefined, host: string | undefined): { color: string; swatch: string | null } {
  const { projects } = useProjects();
  if (!cwd) return { color: DUCK_YELLOW, swatch: null };
  const owner = projects
    .filter((p) => p.folder && (!host || !p.host || p.host === host) && inFolder(cwd, p.folder))
    .sort((a, b) => (b.folder?.length ?? 0) - (a.folder?.length ?? 0))[0];
  return { color: colorOf(owner?.color ?? null) ?? DUCK_YELLOW, swatch: owner?.color ?? null };
}

/** A small duck in the color of the project that owns `cwd`, waddling in place. */
export function WorkingDuck({ cwd, host, waddle = true }: { cwd: string; host: string; waddle?: boolean }) {
  const { color, swatch } = useDuckColor(cwd, host);
  return <DuckArt className="duck-icon" color={color} swatch={swatch} waddle={waddle} />;
}

/** Splash rings and drops where the duck meets the water. */
function splash(stage: HTMLElement, x: number) {
  const el = document.createElement('div');
  el.className = 'duck-splash';
  el.style.left = `${Math.round(x)}px`;
  el.innerHTML = '<i></i><i></i><i></i><b></b>';
  stage.append(el);
  setTimeout(() => el.remove(), 800);
}

/** The duck playing along the composer's top edge while a turn runs. When the turn ends it flies off, then calls onGone. */
export function ComposerDuck({ busy, color, swatch, reduced, onGone }: { busy: boolean; color: string; swatch: string | null; reduced: boolean; onGone: () => void }) {
  // Only the duck swims. A magpie or a theme pack's mascot never floats or splashes: it stays on the bar.
  const bird = useBird();
  const mascot = useThemeMascot();
  const land = bird === 'magpie' || (bird === 'pack' && mascot !== null);
  const stageRef = useRef<HTMLDivElement>(null);
  const duckRef = useRef<HTMLDivElement>(null);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const goneRef = useRef(onGone);
  goneRef.current = onGone;

  useLayoutEffect(() => {
    const stage = stageRef.current;
    const duck = duckRef.current;
    if (!stage || !duck) return;
    if (reduced) {
      // Still duck floating at the left end, no travel.
      duck.style.transform = `translate3d(${INSET - DUCK_W / 2}px, ${land ? 0 : SINK}px, 0)`;
      duck.style.opacity = '1';
      duck.dataset.pose = 'swim';
      return;
    }
    let width = stage.clientWidth;
    let leg: Leg = flyIn(width, Math.random, land ? 'ledge' : 'water');
    let start = performance.now();
    let leaving = false;
    let turn = leg.facing as number;
    let last = start;
    let pose: Pose | '' = '';
    let raf = 0;

    const tick = (now: number) => {
      const dt = Math.min(now - last, 50);
      last = now;
      width = stage.clientWidth;
      // A new turn before the duck is gone keeps it around; its flight loops back in.
      if (busyRef.current) leaving = false;
      else if (!leaving) {
        leaving = true;
        if (leg.pose === 'away') { goneRef.current(); return; }
        if (leg.pose !== 'takeoff') {
          const f = sample(leg, now - start);
          leg = takeoff(f.x, f.y, f.facing, width);
          start = now;
        }
      }
      let elapsed = now - start;
      while (elapsed >= leg.ms) {
        if (leaving && leg.pose === 'takeoff') { goneRef.current(); return; }
        if (!land && leg.ends === 'water' && (leg.pose === 'flyin' || leg.pose === 'plop')) splash(stage, leg.x1);
        start += leg.ms;
        elapsed = now - start;
        leg = nextLeg(leg, width);
      }
      const f = sample(leg, elapsed);
      // Turning around squashes through zero instead of flipping in one frame.
      turn += Math.sign(f.facing - turn) * Math.min(Math.abs(f.facing - turn), dt / 110);
      const x = f.pose === 'away' || leg.pose === 'flyin' || leg.pose === 'takeoff' ? f.x : Math.min(Math.max(f.x, INSET), Math.max(INSET, width - INSET));
      duck.style.transform = `translate3d(${(x - DUCK_W / 2).toFixed(1)}px, ${(-(land ? Math.max(f.y, 0) : f.y)).toFixed(1)}px, 0)`;
      duck.style.opacity = String(f.opacity);
      duck.style.setProperty('--face', turn.toFixed(3));
      if (f.pose !== pose) { pose = f.pose; duck.dataset.pose = pose; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reduced, land]);

  // A reduced-motion duck has no flight to finish, so it leaves with the turn.
  useEffect(() => { if (reduced && !busy) goneRef.current(); }, [reduced, busy]);

  return (
    <div ref={stageRef} className="duck-stage" aria-hidden>
      <div ref={duckRef} className="duck" style={{ width: DUCK_W, height: DUCK_H, opacity: 0 }}>
        <div className="duck-flip">
          <div className="duck-wake"><i /><i /></div>
          <DuckArt color={color} swatch={swatch} />
        </div>
      </div>
    </div>
  );
}
