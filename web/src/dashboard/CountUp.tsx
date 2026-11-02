import { useEffect, useRef, useState } from 'react';
import { useReducedMotionLive } from '../ui/motion';

const MS = 700;

/** A number that eases from its last value to the new one. With reduced motion it jumps. */
export function CountUp({ value, format }: { value: number; format: (n: number) => string }) {
  const reduce = useReducedMotionLive();
  const [shown, setShown] = useState(reduce ? value : 0);
  const from = useRef(reduce ? value : 0);
  useEffect(() => {
    if (reduce) { from.current = value; setShown(value); return; }
    const start = performance.now(), a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - start) / MS);
      const v = a + (value - a) * (1 - Math.pow(1 - p, 3));
      from.current = v;
      setShown(v);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, reduce]);
  return <>{format(shown)}</>;
}

/** False for the first frame, so a bar can grow from zero. Always true with reduced motion. */
export function useArmed(): boolean {
  const reduce = useReducedMotionLive();
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const r = requestAnimationFrame(() => setArmed(true));
    return () => cancelAnimationFrame(r);
  }, []);
  return armed || reduce;
}
