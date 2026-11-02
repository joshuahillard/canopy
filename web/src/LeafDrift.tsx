import { useEffect, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { leafEase, useReducedMotionLive } from './ui/motion';

const colors = ['var(--accent-fill)', 'var(--accent-text)', 'var(--done)'];
const subscribeVisibility = (update: () => void) => {
  document.addEventListener('visibilitychange', update);
  return () => document.removeEventListener('visibilitychange', update);
};
export function usePageVisible() {
  return useSyncExternalStore(subscribeVisibility, () => !document.hidden, () => true);
}
const leaves = [
  { path: 'M2.5 7.5C8.5 7 12 10.5 12 16.5C6 17 2.5 13.5 2.5 7.5Z', viewBox: '2 7 10 10' },
  { path: 'M21.5 7.5C15.5 7 12 10.5 12 16.5C18 17 21.5 13.5 21.5 7.5Z', viewBox: '12 7 10 10' },
];

// Ambient: five small, faint leaves. It should read as weather, not as a scene.
export function LeafDrift({ busy, active = true, turnKey }: { busy: boolean; active?: boolean; turnKey?: string }) {
  const reduced = useReducedMotionLive();
  const visible = usePageVisible();
  const [expired, setExpired] = useState(false);
  const [drifters] = useState(() => Array.from({ length: 5 }, (_, i) => ({
    ...leaves[i % leaves.length],
    color: colors[i % colors.length],
    size: 8 + Math.random() * 8,
    top: 10 + i * 17 + Math.random() * 6,
    duration: 14 + Math.random() * 8,
    delay: i * 1.1 + Math.random() * 0.9,
    opacity: 0.15 + Math.random() * 0.15,
    bob: 6 + Math.random() * 8,
    rotation: -55 + Math.random() * 110,
  })));
  useEffect(() => {
    setExpired(false);
    if (!busy) return;
    const timer = setTimeout(() => setExpired(true), 20_000);
    return () => clearTimeout(timer);
  }, [busy, turnKey]);
  if (reduced || !visible || !active) return null;
  return <div aria-hidden="true" data-leaf-drift className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
    <AnimatePresence>
      {busy && !expired && <motion.div key="drift" className="absolute inset-0" exit={{ opacity: 0 }} transition={{ duration: 1, ease: leafEase }}>
        {drifters.map((leaf, i) => <motion.div key={i} data-drifting-leaf className="absolute left-0 w-full" style={{ top: `${leaf.top}%` }}
          initial={{ x: '-6%', opacity: 0 }} animate={{ x: ['-6%', '106%'], opacity: [0, leaf.opacity, leaf.opacity, 0] }}
          transition={{ duration: leaf.duration, delay: leaf.delay, repeat: Infinity, ease: 'easeInOut', opacity: { duration: leaf.duration, delay: leaf.delay, repeat: Infinity, times: [0, 1 / leaf.duration, 1 - 1 / leaf.duration, 1], ease: ['easeInOut', 'linear', 'easeInOut'] } }}>
          <motion.div style={{ width: leaf.size, height: leaf.size }}
            animate={{ y: [0, leaf.bob, 0, -leaf.bob, 0], rotate: [leaf.rotation, leaf.rotation + 35, leaf.rotation, leaf.rotation - 35, leaf.rotation] }}
            transition={{ duration: leaf.duration, delay: leaf.delay, repeat: Infinity, ease: 'easeInOut' }}>
            <svg width={leaf.size} height={leaf.size} viewBox={leaf.viewBox} focusable="false"><path d={leaf.path} fill={leaf.color} /></svg>
          </motion.div>
        </motion.div>)}
      </motion.div>}
    </AnimatePresence>
  </div>;
}
