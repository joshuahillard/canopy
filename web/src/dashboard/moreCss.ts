// Styles for ./MoreCharts.tsx. Inject next to dashCss; the heatmap tooltip reuses .dg-tip from there.
export const moreCss = `
/* Hour heatmap */
.dm-heat { position: relative; min-width: 0; overflow-x: auto; font-size: var(--fs-meta); line-height: 14px; color: var(--text-3); }
.dm-heat-svg { display: block; outline: none; }
.dm-heat-svg:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 4px; border-radius: 4px; }
.dm-heat-svg:focus-visible .dm-heat-cursor { stroke: var(--focus-ring); stroke-width: 2px; }
.dm-heat-cell { shape-rendering: geometricPrecision; }
.dm-heat-cell:hover { stroke: var(--text-2); stroke-width: 1px; }
.dm-heat-foot { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); margin-top: var(--space-2); min-width: 0; }
.dm-heat-summary { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-2); }
.dm-heat-legend { display: inline-flex; align-items: center; gap: var(--space-2xs); flex: none; }
.dm-heat-legend i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; }
.dm-heat-legend span { margin: 0 var(--space-2xs); }


/* Month forecast */
.dm-fc { display: flex; flex-direction: column; gap: var(--space-half); min-width: 0; }
.dm-fc-track { position: relative; height: 8px; margin-top: var(--space-1); border-radius: 999px; background: color-mix(in srgb, var(--text-3) 18%, transparent); overflow: visible; }
.dm-fc-track i { position: absolute; top: 0; left: 0; height: 100%; display: block; }
.dm-fc-proj { border-radius: 999px; background: color-mix(in srgb, var(--accent-text) 35%, transparent); }
.dm-fc-spent { border-radius: 999px; background: var(--accent-text); }
.dm-fc-budget { width: 2px; height: 14px !important; top: -3px !important; margin-left: calc(var(--space-2xs) * -1); border-radius: 1px; background: var(--waiting); }
.dm-fc-legend { display: flex; flex-wrap: wrap; gap: var(--space-2xs) var(--space-3); font-size: var(--fs-meta); line-height: 14px; color: var(--text-3); }
.dm-fc-legend span { display: inline-flex; align-items: center; gap: var(--space-half); white-space: nowrap; }
.dm-fc-legend i { width: 8px; height: 8px; border-radius: 2px; flex: none; }
.dm-fc-k-spent { background: var(--accent-text); }
.dm-fc-k-proj { background: color-mix(in srgb, var(--accent-text) 35%, transparent); }
.dm-fc-k-budget { width: 2px !important; height: 10px !important; border-radius: 1px !important; background: var(--waiting); }
.dm-fc-line { margin: 0; font-size: var(--fs-meta); line-height: 16px; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dm-fc-line.is-over { color: var(--waiting); }
.dm-fc-spark { display: block; margin-top: var(--space-2xs); }
@media (prefers-reduced-motion: reduce) { .dm-fc-proj, .dm-fc-spent { transition: none; } }
/* Recent chats timeline */
.dtl { min-width: 0; font-size: var(--fs-meta); line-height: 16px; }
.dtl-axis, .dtl-row { display: grid; grid-template-columns: minmax(96px, 30%) minmax(0, 1fr) 64px; column-gap: var(--space-10); align-items: center; }
.dtl-ticks { position: relative; height: 14px; color: var(--text-3); }
.dtl-ticks i { position: absolute; transform: translateX(-50%); font-style: normal; white-space: nowrap; }
.dtl-ticks .dtl-now { transform: translateX(-100%); color: var(--text-2); }
.dtl-rows { margin: var(--space-1) 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: var(--space-2xs); }
.dtl-row { position: relative; width: 100%; min-height: 32px; padding: var(--space-2xs) var(--space-1); border: 0; border-radius: var(--radius-s); background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; box-sizing: border-box; }
.dtl-row:hover { background: var(--hover); }
.dtl-row:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: -2px; }
.dtl-label { display: flex; flex-direction: column; min-width: 0; }
.dtl-title { color: var(--text); font-size: var(--fs-body); line-height: 17px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dtl-sub { color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dtl-track { position: relative; height: 10px; }
.dtl-grid { position: absolute; top: -8px; bottom: -8px; width: 1px; background: color-mix(in srgb, var(--border) 50%, transparent); }
.dtl-bar { position: absolute; top: 1px; height: 8px; border-radius: 4px; }
.dtl-status { display: inline-flex; align-items: center; gap: var(--space-half); white-space: nowrap; }
.dtl-status i { width: 8px; height: 8px; border-radius: 2px; flex: none; }
.dtl-tip { top: 0; }
@container (max-width: 420px) { .dtl-axis, .dtl-row { grid-template-columns: minmax(80px, 38%) minmax(0, 1fr); } .dtl-status { display: none; } .dtl-axis > :last-child { display: none; } }
`;
