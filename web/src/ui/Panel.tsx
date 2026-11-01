import type { ReactNode } from 'react';

export interface PanelProps { title?: ReactNode; actions?: ReactNode; glass?: boolean; padded?: boolean; className?: string; children?: ReactNode }

export function Panel({ title, actions, glass, padded = true, className = '', children }: PanelProps) {
  return (
    <section className={`nk-panel ${glass ? 'glass' : ''} ${padded ? 'nk-panel-padded' : ''} ${className}`}>
      {(title || actions) && (
        <header className="nk-panel-head">
          {title && <h2 className="nk-panel-title">{title}</h2>}
          {actions && <div className="nk-panel-actions">{actions}</div>}
        </header>
      )}
      {children}
    </section>
  );
}
