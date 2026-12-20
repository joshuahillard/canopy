// Styles for ./ToolCharts.tsx and ./AddWidgetTray.tsx. Inject next to dashCss and moreCss.
export const toolCss = `
/* Tool donut */
.dt-tools-wrap { display: flex; flex-direction: column; gap: var(--space-half); min-width: 0; }
.dt-tool-fail { margin: 0; font-size: var(--fs-meta); line-height: 16px; color: var(--text-2); }

/* Cache savings */
.dt-cache { display: flex; flex-direction: column; gap: var(--space-half); min-width: 0; }
.dt-cache-line { margin: 0; font-size: var(--fs-meta); line-height: 16px; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dt-cache-line b { font-weight: var(--fw-medium); color: var(--text); font-variant-numeric: tabular-nums; }
.dt-cache-spark { display: block; margin-top: var(--space-1); }
.dt-cache-bar { fill: var(--done); }
.dt-cache-bar.is-zero { fill: color-mix(in srgb, var(--text-3) 22%, transparent); }

/* Add widget gallery */
.dt-gallery { display: flex; flex-direction: column; gap: var(--space-3); min-width: 0; }
.dt-group-title { margin: 0 0 var(--space-half); font-size: var(--fs-meta); line-height: 14px; font-weight: var(--fw-medium); letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-3); }
.dt-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: var(--space-2); min-width: 0; }
.dt-card { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; column-gap: var(--space-10); align-items: start; padding: var(--space-10) var(--space-3); border: 1px solid var(--border); border-radius: var(--radius-m); background: color-mix(in srgb, var(--raised) 40%, transparent); min-width: 0; }
.dt-card-icon { color: var(--text-3); margin-top: var(--space-2xs); }
.dt-card-text { min-width: 0; display: flex; flex-direction: column; gap: var(--space-2xs); }
.dt-card-name { font-size: var(--fs-body); line-height: 18px; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dt-card-desc { font-size: var(--fs-meta); line-height: 15px; color: var(--text-2); }
.dt-card-add { align-self: center; }
.dt-tray-overlay { width: min(880px, calc(100vw - var(--space-5))); max-height: 80vh; display: flex; flex-direction: column; padding: var(--space-4); }
.dt-tray-overlay .hm-dash-tray { display: flex; flex-direction: column; min-height: 0; }
.dt-tray-overlay .dt-gallery { overflow-y: auto; min-height: 0; }
.hm-dash-tray-head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); margin-bottom: var(--space-3); }
.hm-dash-tray-title { margin: 0; font-size: var(--fs-title); font-weight: var(--fw-semibold); color: var(--text); }
.dt-gallery-empty { margin: 0; font-size: var(--fs-meta); line-height: 16px; color: var(--text-3); }
`;
