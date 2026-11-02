// Canopy motion: soft, leaf-like. Things settle the way a leaf lands: a slow ease-out
// with a slight drift and no bounce. Use these presets; do not invent new curves.
import { useEffect, useState } from 'react';
import type { Transition, Variants } from "motion/react";

export function useReducedMotionLive() {
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(query.matches);
    query.addEventListener('change', update);
    update();
    return () => query.removeEventListener('change', update);
  }, []);
  return reduced;
}

export const leafEase = [0.22, 1, 0.36, 1] as const;

export const leafSpring: Transition = { type: "spring", stiffness: 80, damping: 22, mass: 0.9 };
export const leafFade: Transition = { duration: 0.52, ease: leafEase };

// Cards, rows and tiles entering: drift down a few px with a hint of rotation, then settle.
export const leafIn: Variants = {
  hidden: { opacity: 0, y: -8, rotate: -0.6, scale: 0.985 },
  shown: { opacity: 1, y: 0, rotate: 0, scale: 1, transition: leafSpring },
  done: { opacity: 0.62, transition: { duration: 0.9, ease: leafEase } },
  exit: { opacity: 0, y: 6, transition: { duration: 0.32, ease: leafEase } },
};

// Stagger children so a group arrives like leaves falling one after another.
export const leafStagger: Variants = {
  hidden: {},
  shown: { transition: { staggerChildren: 0.06, delayChildren: 0.04 } },
};

// Working state: a slow breathing glow, 2.8 s, never a spinner flash.
export const breathe = {
  animate: { opacity: [0.55, 1, 0.55] },
  transition: { duration: 2.8, ease: "easeInOut" as const, repeat: Infinity },
};

// Tree edges draw in along their path.
export const edgeDraw: Transition = { duration: 0.7, ease: leafEase };

// Callers check this with useReducedMotionLive() and skip y, rotate,
// scale and repeat when it is true; opacity changes stay.
