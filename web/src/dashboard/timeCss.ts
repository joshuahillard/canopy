// Styles for the productivity and time-by-project widgets in ./TimeWidgets.tsx.
export const timeCss = `
.pr-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: var(--space-3); }
.pr-card { position: relative; display: flex; flex-direction: column; gap: var(--space-half); min-width: 0; padding: var(--space-3) var(--space-14); border: 1px solid var(--border); border-radius: var(--radius-m); background: color-mix(in srgb, var(--raised) 40%, transparent); transition: border-color .2s, transform .2s, background .2s; }
.pr-card:hover { border-color: color-mix(in srgb, var(--accent-fill) 55%, var(--border)); transform: translateY(-1px); }
.pr-card[data-stat="time"] { background: color-mix(in srgb, var(--accent-fill) 16%, transparent); border-color: color-mix(in srgb, var(--accent-fill) 45%, var(--border)); }
.pr-card .hm-label { white-space: nowrap; }
.pr-num { font-size: var(--fs-num-lg); line-height: 38px; font-weight: var(--fw-semibold); letter-spacing: -0.01em; color: var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; }
.pr-top { display: flex; align-items: center; gap: var(--space-2); min-height: 38px; font-size: var(--fs-num-xs); line-height: 28px; font-weight: var(--fw-semibold); color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pr-top .tp-idle { margin: var(--space-half) 0 0; font-size: var(--fs-meta); line-height: 16px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tp .cc-ring { flex: none; }
.pr-trend { display: inline-flex; gap: var(--space-half); align-items: baseline; font-size: var(--fs-meta); line-height: 16px; color: var(--text-2); }
.pr-trend[data-dir="up"] { color: var(--text); }
.pr-trend[data-dir="down"] { color: var(--text-2); }
.pr-bars { display: flex; align-items: flex-end; gap: var(--space-2xs); height: 40px; margin-top: auto; padding-top: var(--space-1); }
.pr-bar { flex: 1 1 0; min-width: 2px; max-width: 14px; height: 100%; display: flex; align-items: flex-end; border-radius: 2px 2px 0 0; background: color-mix(in srgb, var(--text-3) 12%, transparent); }
.pr-bar i { display: block; width: 100%; border-radius: 2px 2px 0 0; background: color-mix(in srgb, var(--accent-fill) 70%, transparent); transition: height .7s cubic-bezier(.22,1,.36,1), background .2s; }
.pr-bar:hover i, .pr-bar[data-last] i { background: var(--accent-text); }
/* Cost and token tiles sit below the productivity block, so they stay small. */
.hm-dash-widget[data-widget="costToday"] .hm-tile, .hm-dash-widget[data-widget="tokensToday"] .hm-tile { min-height: 0; gap: var(--space-1); padding: var(--space-3) var(--space-4) var(--space-2); }
.hm-dash-widget[data-widget="costToday"] .hm-num, .hm-dash-widget[data-widget="tokensToday"] .hm-num { font-size: var(--fs-num-sm); line-height: 30px; }
.hm-dash-widget[data-widget="costToday"] .dg-spark { height: 24px; }

.tp-total { font-size: var(--fs-body); font-weight: var(--fw-semibold); color: var(--text); }
.tp { display: flex; flex-direction: column; gap: var(--space-14); }
.tp-cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: var(--space-6); }
.tp-sub { margin: 0 0 var(--space-half); font-size: var(--fs-meta); font-weight: var(--fw-medium); color: var(--text-primary); }
.tp-cap { font-weight: 400; }
.tp-dot { width: 8px; height: 8px; border-radius: 2px; flex: none; }
@container (max-width: 975px) { .tp-cols { grid-template-columns: minmax(0, 1fr); gap: var(--space-4); } }
@media (prefers-reduced-motion: reduce) {
  .pr-card, .pr-bar i { transition: none; }
  .pr-card:hover { transform: none; }
}
`;
