import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { DUCK_H, DUCK_W, INSET, SINK, flyIn, nextLeg, sample, takeoff, type Leg, type Pose } from './duckPlan';
import { colorOf, useProjects } from '../projects/projects';
import { inFolder } from '../projects/folder';

/** Rubber-duck yellow, for chats outside any colored project. */
export const DUCK_YELLOW = '#ffd23f';

/** Orange and coral ducks get a yellow bill so it still shows. */
const billFor = (swatch: string | null | undefined) => (swatch === 'orange' || swatch === 'coral' ? '#ffd86b' : '#ff9a2e');

/** The duck, facing right, on a 32 x 28 grid with its feet on the bottom edge. */
export function DuckArt({ color, swatch, className }: { color: string; swatch?: string | null; className?: string }) {
  return (
    <svg viewBox="0 0 32 28" className={`duck-svg ${className ?? ''}`} style={{ '--duck': color, '--bill': billFor(swatch) } as CSSProperties} aria-hidden>
      <g className="duck-rock">
        <g className="duck-feet">
          <g className="duck-foot duck-foot-b"><path d="M17.6 23.6v2.6" /><path d="M15.6 27.4c1.2-1.6 3.4-1.6 4.4 0z" /></g>
          <g className="duck-foot duck-foot-a"><path d="M13 23.8v2.4" /><path d="M11 27.4c1.2-1.6 3.4-1.6 4.4 0z" /></g>
        </g>
        <path className="duck-tail duck-fill" d="M6.4 17.6C3.6 16.9 2.5 13.4 3.3 11c2 1.7 4.4 2.6 6.5 3.1z" />
        <path className="duck-fill" d="M4.8 17.4c0-4.8 4.6-6.4 9.2-5.8 3.4.4 5.6 2 8.4 1.8 4-.2 5.4 2.8 4.8 5.8-.8 4.2-5.4 6.4-11.6 6.4-6.6 0-10.8-3.2-10.8-8.2z" />
        <ellipse className="duck-shine" cx="10.4" cy="14.6" rx="3" ry="1.1" transform="rotate(-14 10.4 14.6)" />
        <path className="duck-wing" d="M10.2 16.6c2.4-2 7.4-1.8 9.2.6-1.2 3.4-6 4.2-8.8 2.4 1-.4 1.4-1 1.4-1.4-.8-.2-1.4-.8-1.8-1.6z" />
        <g className="duck-head">
          <path className="duck-fill" d="M20.6 3.8c.1-1.7 1.8-2.4 2.7-1.3-1.1 0-1.5.7-1.3 1.3z" />
          <circle className="duck-fill" cx="21.6" cy="9.6" r="6.4" />
          <circle className="duck-cheek" cx="23.7" cy="11.8" r="1.5" />
          <g className="duck-eye">
            <ellipse cx="23.4" cy="8.3" rx="1.25" ry="1.45" fill="#1f1a17" />
            <circle cx="23.85" cy="7.8" r="0.45" fill="#fff" />
          </g>
          <path className="duck-bill" d="M26.6 9.4c2-.8 4.8-.4 5 1.2.1 1.1-1.2 1.7-3 1.6-1-.1-1.7-.4-2-.8z" />
          <path className="duck-mouth" d="M27.2 10.9c1.4.2 2.8.1 4-.2" />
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
      duck.style.transform = `translate3d(${INSET - DUCK_W / 2}px, ${SINK}px, 0)`;
      duck.style.opacity = '1';
      duck.dataset.pose = 'swim';
      return;
    }
    let width = stage.clientWidth;
    let leg: Leg = flyIn(width, Math.random, 'water');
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
        if (leg.ends === 'water' && (leg.pose === 'flyin' || leg.pose === 'plop')) splash(stage, leg.x1);
        start += leg.ms;
        elapsed = now - start;
        leg = nextLeg(leg, width);
      }
      const f = sample(leg, elapsed);
      // Turning around squashes through zero instead of flipping in one frame.
      turn += Math.sign(f.facing - turn) * Math.min(Math.abs(f.facing - turn), dt / 110);
      const x = f.pose === 'away' || leg.pose === 'flyin' || leg.pose === 'takeoff' ? f.x : Math.min(Math.max(f.x, INSET), Math.max(INSET, width - INSET));
      duck.style.transform = `translate3d(${(x - DUCK_W / 2).toFixed(1)}px, ${(-f.y).toFixed(1)}px, 0)`;
      duck.style.opacity = String(f.opacity);
      duck.style.setProperty('--face', turn.toFixed(3));
      if (f.pose !== pose) { pose = f.pose; duck.dataset.pose = pose; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reduced]);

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
