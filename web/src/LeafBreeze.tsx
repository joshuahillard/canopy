import { useState } from 'react';
import { motion } from 'motion/react';
import { useReducedMotionLive } from './ui/motion';
import { usePageVisible } from './LeafDrift';

const colors = ['var(--accent-fill)', 'var(--accent-text)', 'var(--done)'];
const shapes = [
  { path: 'M2.5 7.5C8.5 7 12 10.5 12 16.5C6 17 2.5 13.5 2.5 7.5Z', viewBox: '2 7 10 10' },
  { path: 'M21.5 7.5C15.5 7 12 10.5 12 16.5C18 17 21.5 13.5 21.5 7.5Z', viewBox: '12 7 10 10' },
];

// Leaves blow left to right across the page behind the content. Decorative only.
export function LeafBreeze({ count = 9 }: { count?: number }) {
  const reduced = useReducedMotionLive();
  const visible = usePageVisible();
  const [leaves] = useState(() => Array.from({ length: count }, (_, i) => ({
    ...shapes[i % shapes.length],
    color: colors[i % colors.length],
    size: 14 + Math.random() * 12,
    top: 4 + (i / count) * 88 + Math.random() * 6,
    duration: 9 + Math.random() * 7,
    delay: -Math.random() * 12,
    opacity: 0.35 + Math.random() * 0.2,
    bob: 8 + Math.random() * 14,
    spin: 25 + Math.random() * 35,
  })));
  if (reduced || !visible) return null;
  return <div aria-hidden="true" data-leaf-breeze className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
    {leaves.map((l, i) => <motion.div key={i} data-breeze-leaf className="absolute left-0 w-full" style={{ top: `${l.top}%` }}
      animate={{ x: ['-5%', '105%'], opacity: [0, l.opacity, l.opacity, 0] }}
      transition={{ duration: l.duration, delay: l.delay, repeat: Infinity, ease: 'linear', opacity: { duration: l.duration, delay: l.delay, repeat: Infinity, ease: 'linear', times: [0, 0.08, 0.92, 1] } }}>
      <motion.div style={{ width: l.size, height: l.size }}
        animate={{ y: [0, l.bob, 0, -l.bob, 0], rotate: [-l.spin, l.spin, -l.spin] }}
        transition={{ duration: l.duration / 2.5, repeat: Infinity, ease: 'easeInOut' }}>
        <svg width={l.size} height={l.size} viewBox={l.viewBox} focusable="false"><path d={l.path} fill={l.color} /></svg>
      </motion.div>
    </motion.div>)}
  </div>;
}
