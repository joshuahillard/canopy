import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Renders frosted overlays on `document.body` so backdrop-filter samples the page, not a parent glass panel. */
export function BodyPortal({ children }: { children: ReactNode }) {
  return createPortal(children, document.body);
}
