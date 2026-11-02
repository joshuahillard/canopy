import { motion } from 'motion/react';
import { useReducedMotionLive } from './ui/motion';
import { usePageVisible } from './LeafDrift';

// `sprout` plays once on load: the stem grows up, a leaf opens on each side, then the bud rises.
// `blooming` loops a sway of the full plant while a chat works, so the mark never shrinks to a dot.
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
  const timing = loop
    ? { duration: CYCLE, times: T, ease: EASE, repeat: Infinity, repeatDelay: 0.3 }
    : { duration: 1.4, times: T.slice(0, 4).map((t) => t / 0.62), ease: EASE };
  // Sprout keyframes line up with T[0..3]: seed, stem up, leaves open, bud up.
  // Loop keyframes line up with all of T and keep every part at full size.
  const still = { duration: 0 };
  const stem = once ? { animate: { scaleY: [0.15, 1, 1, 1] }, transition: timing } : { animate: { scaleY: 1 }, transition: still };
  const leaf = (side: 1 | -1) => loop
    ? { animate: { scale: 1, rotate: [0, side * 14, 0, side * -6, 0, 0] }, transition: timing }
    : once
      ? { animate: { scale: [0, 0, 1, 1], rotate: [side * 55, side * 55, 0, 0] }, transition: timing }
      : { animate: { scale: 1, rotate: 0 }, transition: still };
  const bud = loop
    ? { animate: { scale: [1, 0.9, 1, 1, 1, 1], y: [0, -1.5, 0, -0.75, 0, 0] }, transition: timing }
    : once
      ? { animate: { scale: [0, 0, 0.4, 1], y: [3, 3, 2, 0] }, transition: timing }
      : { animate: { scale: 1, y: 0 }, transition: still };
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
      focusable="false"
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
