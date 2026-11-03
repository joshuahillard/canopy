import type { CSSProperties } from 'react';
import type { Color } from './boardCfg';

const initials = (name: string) => {
  const w = name.trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] ?? '?') + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase();
};

/** Small colored pill for a field value (client, type, priority, health). */
export function FieldChip({ label, color, title }: { label: string; color: Color | null; title?: string }) {
  return (
    <span className={`bd-fc bd-c-${color ?? 'gray'}`} title={title ?? label}>
      <span className="bd-fc-text">{label}</span>
    </span>
  );
}

/** Initials in a colored circle. */
export function Avatar({ name, color, size = 20 }: { name: string; color: Color | null; size?: number }) {
  return (
    <span className={`bd-avatar bd-c-${color ?? 'gray'}`} title={name} role="img" aria-label={name}
      style={{ '--av': `${size}px` } as CSSProperties}>{initials(name)}</span>
  );
}
