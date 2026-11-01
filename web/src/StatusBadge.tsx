import { AlertTriangle, Check, Circle, Hand, Loader, Pause } from 'lucide-react';
import { motion } from 'motion/react';
import type { ComponentType } from 'react';

export type Status = 'working' | 'waiting' | 'done' | 'idle' | 'stale' | 'ended';

const META: Record<Status, { label: string; color: string; Icon: ComponentType<{ size?: number; strokeWidth?: number }> }> = {
  working: { label: 'Working', color: 'var(--working)', Icon: Loader },
  waiting: { label: 'Waiting', color: 'var(--waiting)', Icon: Hand },
  done: { label: 'Done', color: 'var(--done)', Icon: Check },
  idle: { label: 'Idle', color: 'var(--idle)', Icon: Pause },
  stale: { label: 'Stale', color: 'var(--stale)', Icon: AlertTriangle },
  ended: { label: 'Ended', color: 'var(--ended)', Icon: Circle },
};

export function statusColor(status: Status): string {
  return (META[status] ?? META.idle).color;
}

export function StatusBadge({ status, size = 'md' }: { status: Status; size?: 'sm' | 'md' }) {
  const { label, color, Icon } = META[status] ?? META.idle;
  const px = size === 'sm' ? 12 : 14;
  const icon =
    status === 'working' ? (
      <motion.span
        style={{ display: 'inline-flex' }}
        animate={{ rotate: 360 }}
        transition={{ duration: 1.2, repeat: Infinity, ease: 'linear' }}
      >
        <Icon size={px} strokeWidth={2} />
      </motion.span>
    ) : (
      <Icon size={px} strokeWidth={2} />
    );
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: size === 'sm' ? '2px 8px' : '3px 10px',
        borderRadius: 999,
        background: `color-mix(in srgb, ${color} 12%, transparent)`,
        color,
        fontSize: size === 'sm' ? 11 : 12,
        fontWeight: 500,
        lineHeight: 1.4,
        whiteSpace: 'nowrap',
      }}
    >
      {icon}
      {label}
    </span>
  );
}

export function MachineBadge({ host }: { host: string }) {
  const color = host === 'STREAM-PC' ? 'var(--stream)' : host === 'MAIN-PC' ? 'var(--main)' : 'var(--text-3)';
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-2)', whiteSpace: 'nowrap' }}>
      <span style={{ width: 8, height: 8, borderRadius: 999, background: color, flexShrink: 0 }} />
      {host}
    </span>
  );
}
