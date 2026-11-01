import type { ReactNode } from 'react';

export interface PageHeaderProps { title: string; subtitle?: ReactNode; banner?: string; actions?: ReactNode }

export function PageHeader({ title, subtitle, banner, actions }: PageHeaderProps) {
  return (
    <header className="nk-page-header">
      <div className="nk-banner" style={banner ? { backgroundImage: `url(${banner})` } : undefined} aria-hidden />
      <div className="nk-page-header-row">
        <div className="min-w-0">
          <h1 className="nk-page-title">{title}</h1>
          {subtitle && <p className="nk-page-sub">{subtitle}</p>}
        </div>
        {actions && <div className="nk-page-actions">{actions}</div>}
      </div>
    </header>
  );
}
