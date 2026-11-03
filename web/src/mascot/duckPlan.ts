/** The composer duck's motion script. Pure, so tests can step it without a browser.
 *  x is the duck's center along the composer's top edge. y is the height of its feet
 *  above that edge: 0 stands on the bar, -SINK floats in it, positive is in the air. */

export const DUCK_W = 30;
export const DUCK_H = 26;
export const SINK = 8;
export const INSET = 22;
const SWIM_SPEED = 30;
const WADDLE_SPEED = 20;
const FLY_HEIGHT = 84;

export type Pose = 'swim' | 'dabble' | 'hop' | 'waddle' | 'plop' | 'takeoff' | 'away' | 'flyin' | 'land';
export type Ground = 'water' | 'ledge';

export interface Leg {
  pose: Exclude<Pose, 'land'>;
  ms: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  facing: 1 | -1;
  /** Where the duck ends up: water legs end in a splash. */
  ends: Ground | 'air';
}

export interface Frame { x: number; y: number; facing: 1 | -1; opacity: number; pose: Pose }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const ease = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const between = (lo: number, hi: number, r: number) => lo + (hi - lo) * r;

/** Room ahead of the duck before the inset edge it is facing. */
function room(x: number, facing: 1 | -1, width: number) {
  return facing > 0 ? width - INSET - x : x - INSET;
}

/** Turns around when there is too little room ahead for a stretch of `need` px. */
function face(x: number, facing: 1 | -1, width: number, need: number): 1 | -1 {
  return room(x, facing, width) < need ? (-facing as 1 | -1) : facing;
}

function travel(pose: 'swim' | 'waddle', x: number, facing: 1 | -1, width: number, r: () => number): Leg {
  const f = face(x, facing, width, 40);
  const dist = Math.max(0, Math.min(between(70, 170, r()), room(x, f, width)));
  const y = pose === 'swim' ? -SINK : 0;
  return { pose, ms: (dist / (pose === 'swim' ? SWIM_SPEED : WADDLE_SPEED)) * 1000, x0: x, x1: x + f * dist, y0: y, y1: y, facing: f, ends: pose === 'swim' ? 'water' : 'ledge' };
}

function step(pose: 'hop' | 'plop', x: number, facing: 1 | -1, width: number): Leg {
  const f = face(x, facing, width, 24);
  const up = pose === 'hop';
  return { pose, ms: up ? 520 : 460, x0: x, x1: x + f * 16, y0: up ? -SINK : 0, y1: up ? 0 : -SINK, facing: f, ends: up ? 'ledge' : 'water' };
}

export function takeoff(x: number, y: number, facing: 1 | -1, width: number): Leg {
  const f = face(x, facing, width, 60);
  return { pose: 'takeoff', ms: 1600, x0: x, x1: x + f * 120, y0: y, y1: FLY_HEIGHT, facing: f, ends: 'air' };
}

/** Flies in from off to one side and lands in the water or on the bar. */
export function flyIn(width: number, r: () => number, ground: Ground = r() < 0.65 ? 'water' : 'ledge'): Leg {
  const land = between(0.25, 0.75, r()) * width;
  const facing: 1 | -1 = r() < 0.5 ? 1 : -1;
  return { pose: 'flyin', ms: 1800, x0: land - facing * 140, x1: land, y0: FLY_HEIGHT, y1: ground === 'water' ? -SINK : 0, facing, ends: ground };
}

/** The next leg after `prev` ends. */
export function nextLeg(prev: Leg, width: number, r: () => number = Math.random): Leg {
  const x = clamp(prev.x1, INSET, Math.max(INSET, width - INSET));
  const roll = r();
  switch (prev.pose) {
    case 'flyin': return prev.ends === 'water' ? travel('swim', x, prev.facing, width, r) : travel('waddle', x, prev.facing, width, r);
    case 'plop':
    case 'dabble': return travel('swim', x, prev.facing, width, r);
    case 'hop': return travel('waddle', x, prev.facing, width, r);
    case 'swim':
      if (roll < 0.35) return { pose: 'dabble', ms: 1900, x0: x, x1: x, y0: -SINK, y1: -SINK, facing: prev.facing, ends: 'water' };
      if (roll < 0.6) return step('hop', x, prev.facing, width);
      if (roll < 0.75) return travel('swim', x, prev.facing, width, r);
      return takeoff(x, -SINK, prev.facing, width);
    case 'waddle':
      if (roll < 0.45) return step('plop', x, prev.facing, width);
      if (roll < 0.6) return travel('waddle', x, prev.facing, width, r);
      return takeoff(x, 0, prev.facing, width);
    case 'takeoff': return { pose: 'away', ms: between(1200, 2600, r()), x0: x, x1: x, y0: FLY_HEIGHT, y1: FLY_HEIGHT, facing: prev.facing, ends: 'air' };
    case 'away': return flyIn(width, r);
  }
}

/** Where the duck is `ms` into `leg`. */
export function sample(leg: Leg, ms: number): Frame {
  const t = leg.ms > 0 ? clamp(ms / leg.ms, 0, 1) : 1;
  const { x0, x1, y0, y1, facing } = leg;
  switch (leg.pose) {
    case 'swim':
    case 'waddle':
    case 'dabble':
      return { x: lerp(x0, x1, t), y: y0, facing, opacity: 1, pose: leg.pose };
    case 'hop':
    case 'plop':
      // A little arc between water and bar.
      return { x: lerp(x0, x1, ease(t)), y: lerp(y0, y1, t) + Math.sin(Math.PI * t) * 11, facing, opacity: 1, pose: leg.pose };
    case 'takeoff': {
      // Runs and flaps along the surface for the first quarter, then climbs away and fades.
      const climb = clamp((t - 0.22) / 0.78, 0, 1);
      return { x: lerp(x0, x1, t * t * 0.6 + t * 0.4), y: lerp(y0, y1, climb * climb), facing, opacity: 1 - clamp((t - 0.7) / 0.3, 0, 1), pose: 'takeoff' };
    }
    case 'away':
      return { x: x1, y: y1, facing, opacity: 0, pose: 'away' };
    case 'flyin': {
      const glide = 1 - (1 - t) * (1 - t);
      return { x: lerp(x0, x1, glide), y: lerp(y0, y1, ease(t)), facing, opacity: clamp(t / 0.25, 0, 1), pose: t > 0.78 ? 'land' : 'flyin' };
    }
  }
}
