import type { CSSProperties, ReactNode } from 'react';

// Wrap the label of anything that is working. Pass `text` when children are not a plain string so the
// band width follows the label length.
export function Shimmer({ children, text, className = '' }: { children: ReactNode; text?: string; className?: string }) {
  const length = (text ?? (typeof children === 'string' ? children : '')).length || 20;
  return <span data-shimmer className={`shimmer-text ${className}`.trim()} style={{ '--spread': `${length * 3}px` } as CSSProperties}>{children}</span>;
}
