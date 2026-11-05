// Styles for ./ToolCharts.tsx and ./AddWidgetTray.tsx. Inject next to dashCss and moreCss.
export const toolCss = `
/* Tool table */
.dt-tools { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 6px; min-width: 0; font-size: 12px; line-height: 16px; }
.dt-tools-wrap { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.dt-tool-head { font-size: 12px; line-height: 14px; color: var(--text-3); }
.dt-tool { display: grid; grid-template-columns: minmax(0, 1fr) 48px 76px; align-items: center; column-gap: 10px; min-width: 0; }
.dt-tool-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text); }
.dt-tool-name span { color: var(--text-3); }
.dt-tool-n { text-align: right; color: var(--text-2); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dt-tool-err { text-align: right; color: var(--text-3); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dt-tool-err.is-err { color: var(--text); font-weight: var(--fw-medium); }
.dt-tool:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: 2px; }

/* Cache savings */
.dt-cache { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.dt-cache-line { margin: 0; font-size: 12px; line-height: 16px; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dt-cache-line b { font-weight: var(--fw-medium); color: var(--text); font-variant-numeric: tabular-nums; }
.dt-cache-spark { display: block; margin-top: 4px; }
.dt-cache-bar { fill: var(--done); }
.dt-cache-bar.is-zero { fill: color-mix(in srgb, var(--text-3) 22%, transparent); }

/* Add widget gallery */
.dt-gallery { display: flex; flex-direction: column; gap: var(--space-3); min-width: 0; }
.dt-group-title { margin: 0 0 6px; font-size: 12px; line-height: 14px; font-weight: var(--fw-medium); letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-3); }
.dt-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px; min-width: 0; }
.dt-card { display: grid; grid-template-columns: 16px minmax(0, 1fr) auto; column-gap: 10px; align-items: start; padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--radius-m); background: color-mix(in srgb, var(--raised) 40%, transparent); min-width: 0; }
.dt-card-icon { color: var(--text-3); margin-top: 1px; }
.dt-card-text { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dt-card-name { font-size: 13px; line-height: 18px; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dt-card-desc { font-size: 12px; line-height: 15px; color: var(--text-2); }
.dt-card-add { align-self: center; height: 32px; padding: 0 10px; font-size: 12px; border: 1px solid var(--border); border-radius: var(--radius-s); background: color-mix(in srgb, var(--surface) 50%, transparent); color: var(--text); cursor: pointer; white-space: nowrap; }
.dt-card-add:hover { background: var(--hover); }
.dt-card-add:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: 1px; }
.dt-gallery-empty { margin: 0; font-size: 12px; line-height: 16px; color: var(--text-3); }
`;
