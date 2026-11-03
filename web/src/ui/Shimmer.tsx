import type { ReactNode } from 'react';

// Wrap the label of anything that is working.
export function Shimmer({ children, className = '' }: { children: ReactNode; text?: string; className?: string }) {
  return <span data-shimmer className={`shimmer-text ${className}`.trim()}>{children}</span>;
}
