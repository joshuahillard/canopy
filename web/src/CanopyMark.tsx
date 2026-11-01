import { motion, useReducedMotion } from 'motion/react';

// Bloom: the side leaves open outward from the stem and the bud rises, then they fold back.
// One slow breath, 3.2 s, looping only while a chat is working.
const BLOOM = { duration: 3.2, ease: 'easeInOut' as const, repeat: Infinity };
const STEM = { originX: '12px', originY: '16.5px', transformBox: 'view-box' as const };

export function CanopyMark({ size = 20, className, blooming = false }: { size?: number; className?: string; blooming?: boolean }) {
  const reduce = useReducedMotion();
  const live = blooming && !reduce;
  const leaf = (deg: number) => (live ? { animate: { rotate: [0, deg, 0] }, transition: BLOOM } : { animate: { rotate: 0 } });
  return (
    <motion.svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
      focusable="false"
      animate={blooming && reduce ? { opacity: [0.6, 1, 0.6] } : { opacity: 1 }}
      transition={blooming && reduce ? BLOOM : undefined}
    >
      <motion.path d="M2.5 7.5C8.5 7 12 10.5 12 16.5C6 17 2.5 13.5 2.5 7.5Z" fill="var(--accent-fill)" style={STEM} {...leaf(-16)} />
      <motion.path d="M21.5 7.5C15.5 7 12 10.5 12 16.5C18 17 21.5 13.5 21.5 7.5Z" fill="var(--accent-fill)" style={STEM} {...leaf(16)} />
      <motion.path
        d="M12 1.5C16.2 5.5 16.2 11.5 12 16.5C7.8 11.5 7.8 5.5 12 1.5Z"
        fill="var(--accent-text)"
        style={STEM}
        {...(live ? { animate: { scale: [1, 1.12, 1], y: [0, -0.6, 0] }, transition: BLOOM } : { animate: { scale: 1, y: 0 } })}
      />
      <rect x="10.4" y="14.5" width="3.2" height="8" rx="1.2" fill="var(--done)" />
    </motion.svg>
  );
}

export function CanopyWordmark({ blooming = false }: { blooming?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <CanopyMark size={20} blooming={blooming} />
      <span className="text-[15px] font-semibold text-text">Canopy</span>
    </span>
  );
}
