import { motion } from 'motion/react';
import { useReducedMotionLive } from './ui/motion';
import { usePageVisible } from './LeafDrift';

// Sprout: the stem grows up, a leaf opens on each side, then the bud rises.
// `blooming` loops it while a chat works; `sprout` plays it once (the wordmark on load).
// Both forms carry .cm-mark so a theme pack's theme.css can swap the plant for its own mark.
const EASE = [0.22, 1, 0.36, 1] as const;
const CYCLE = 3.6;
const T = [0, 0.18, 0.42, 0.62, 0.86, 1];
const STEM_ORIGIN = { originX: '12px', originY: '22.5px', transformBox: 'view-box' as const };
const LEAF_ORIGIN = { originX: '12px', originY: '16.5px', transformBox: 'view-box' as const };

export function CanopyMark({ size = 20, className, blooming = false, sprout = false }: {
  size?: number; className?: string; blooming?: boolean; sprout?: boolean;
}) {
  const reduced = useReducedMotionLive();
  const visible = usePageVisible();
  const reduce = reduced || !visible;
  const loop = blooming && !reduce;
  const once = sprout && !blooming && !reduce;
  // The loop runs as a CSS animation: a motion keyframe loop restarts whenever a parent re-renders (the sidebar clock
  // re-renders every second), which froze the plant mid-cycle.
  if (loop) return (
    <svg width={size} height={size} viewBox="0 0 24 24" className={`cm-mark cm-bloom${className ? ` ${className}` : ''}`} aria-hidden="true" focusable="false" style={{ overflow: 'visible' }}>
      <path className="cm-leaf cm-leaf-l" d="M2.5 7.5C8.5 7 12 10.5 12 16.5C6 17 2.5 13.5 2.5 7.5Z" fill="var(--accent-fill)" />
      <path className="cm-leaf cm-leaf-r" d="M21.5 7.5C15.5 7 12 10.5 12 16.5C18 17 21.5 13.5 21.5 7.5Z" fill="var(--accent-fill)" />
      <path className="cm-bud" d="M12 1.5C16.2 5.5 16.2 11.5 12 16.5C7.8 11.5 7.8 5.5 12 1.5Z" fill="var(--accent-text)" />
      <rect className="cm-stem" x="10.4" y="14.5" width="3.2" height="8" rx="1.2" fill="var(--done)" />
    </svg>
  );
  const timing = loop
    ? { duration: CYCLE, times: T, ease: EASE, repeat: Infinity, repeatDelay: 0.3 }
    : { duration: 1.4, times: T.slice(0, 4).map((t) => t / 0.62), ease: EASE };
  // Each keyframe list lines up with T: seed, stem up, leaves open, bud up, hold, fold back.
  const frames = (full: number[]) => (loop ? full : full.slice(0, 4));
  const animate = loop || once;
  const stem = animate ? { animate: { scaleY: frames([0.15, 1, 1, 1, 1, 0.15]) }, transition: timing } : { animate: { scaleY: 1 }, transition: { duration: 0 } };
  const leaf = (side: 1 | -1) => animate
    ? { animate: { scale: frames([0, 0, 1, 1, 1, 0]), rotate: frames([side * 55, side * 55, 0, 0, 0, side * 55]) }, transition: timing }
    : { animate: { scale: 1, rotate: 0 }, transition: { duration: 0 } };
  const bud = animate
    ? { animate: { scale: frames([0, 0, 0.4, 1, 1, 0]), y: frames([3, 3, 2, 0, 0, 3]) }, transition: timing }
    : { animate: { scale: 1, y: 0 }, transition: { duration: 0 } };
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={`cm-mark${className ? ` ${className}` : ''}`}
      aria-hidden="true"
      focusable="false"
      style={{ overflow: 'visible' }}
      initial={false}
      animate={{ opacity: 1 }}
      transition={{ duration: 0 }}
    >
      <motion.path d="M2.5 7.5C8.5 7 12 10.5 12 16.5C6 17 2.5 13.5 2.5 7.5Z" fill="var(--accent-fill)" style={LEAF_ORIGIN} {...leaf(1)} />
      <motion.path d="M21.5 7.5C15.5 7 12 10.5 12 16.5C18 17 21.5 13.5 21.5 7.5Z" fill="var(--accent-fill)" style={LEAF_ORIGIN} {...leaf(-1)} />
      <motion.path d="M12 1.5C16.2 5.5 16.2 11.5 12 16.5C7.8 11.5 7.8 5.5 12 1.5Z" fill="var(--accent-text)" style={LEAF_ORIGIN} {...bud} />
      <motion.rect x="10.4" y="14.5" width="3.2" height="8" rx="1.2" fill="var(--done)" style={STEM_ORIGIN} {...stem} />
    </motion.svg>
  );
}

export function CanopyWordmark({ blooming = false }: { blooming?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <CanopyMark size={20} blooming={blooming} sprout />
      <span className="text-[15px] font-semibold text-text">Canopy</span>
    </span>
  );
}
