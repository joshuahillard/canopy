import { motion, useReducedMotion } from 'motion/react';

export type Status = 'working' | 'waiting' | 'done' | 'idle' | 'stale' | 'ended';

const META: Record<Status, { label: string; color: string }> = {
  working: { label: 'Working', color: 'var(--working)' },
  waiting: { label: 'Waiting', color: 'var(--waiting)' },
  done: { label: 'Done', color: 'var(--done)' },
  idle: { label: 'Idle', color: 'var(--idle)' },
  stale: { label: 'Stale', color: 'var(--stale)' },
  ended: { label: 'Ended', color: 'var(--ended)' },
};

export function statusColor(status: Status): string {
  return (META[status] ?? META.idle).color;
}

export function StatusBadge({ status, size = 'md' }: { status: Status; size?: 'sm' | 'md' }) {
  const { label, color } = META[status] ?? META.idle;
  const still = useReducedMotion();
  const dot = { width: 7, height: 7, borderRadius: 999, background: color, flexShrink: 0 } as const;
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        color: 'var(--text-2)',
        fontSize: size === 'sm' ? 11 : 12,
        lineHeight: 1.4,
        whiteSpace: 'nowrap',
      }}
    >
      {status === 'working' && !still ? (
        <motion.span
          style={dot}
          aria-hidden
          animate={{ opacity: [1, 0.4, 1] }}
          transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
        />
      ) : (
        <span style={dot} aria-hidden />
      )}
      {label}
    </span>
  );
}

export function MachineBadge({ host }: { host: string }) {
  const color = host === 'STREAM-PC' ? 'var(--stream)' : host === 'MAIN-PC' ? 'var(--main)' : 'var(--text-3)';
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>
      <span style={{ width: 8, height: 8, borderRadius: 999, background: color, flexShrink: 0 }} aria-hidden />
      {host}
    </span>
  );
}
