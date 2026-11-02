// Styles for ./MoreCharts.tsx. Inject next to dashCss; the heatmap tooltip reuses .dg-tip from there.
export const moreCss = `
/* Hour heatmap */
.dm-heat { position: relative; min-width: 0; overflow-x: auto; font-size: 11px; line-height: 14px; color: var(--text-3); }
.dm-heat-svg { display: block; outline: none; }
.dm-heat-svg:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 4px; border-radius: 4px; }
.dm-heat-svg:focus-visible .dm-heat-cursor { stroke: var(--focus-ring); stroke-width: 2px; }
.dm-heat-cell { shape-rendering: geometricPrecision; }
.dm-heat-cell:hover { stroke: var(--text-2); stroke-width: 1px; }
.dm-heat-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 8px; min-width: 0; }
.dm-heat-summary { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-2); }
.dm-heat-legend { display: inline-flex; align-items: center; gap: 3px; flex: none; }
.dm-heat-legend i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; }
.dm-heat-legend span { margin: 0 2px; }

/* Top chats */
.dm-chats { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; min-width: 0; }
.dm-chat { min-width: 0; }
.dm-chat-row { display: grid; grid-template-columns: 18px minmax(0, 1fr) 56px 52px; align-items: center; column-gap: 10px; width: calc(100% + 12px); padding: 6px 6px; margin: 0 -6px; border: 0; border-radius: var(--radius-s); background: transparent; color: inherit; text-align: left; font: inherit; font-size: 12px; line-height: 16px; min-width: 0; box-sizing: border-box; }
.dm-chat-btn { cursor: pointer; }
.dm-chat-btn:hover { background: var(--hover); }
.dm-chat-btn:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: -2px; }
.dm-chat-rank { color: var(--text-3); font-variant-numeric: tabular-nums; text-align: right; }
.dm-chat-main { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.dm-chat-title { font-size: 13px; line-height: 18px; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dm-chat-sub { display: flex; align-items: center; gap: 6px; min-width: 0; font-size: 11px; line-height: 14px; color: var(--text-3); }
.dm-chat-engine { flex: none; padding: 0 5px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface); color: var(--text-2); font-size: 10px; line-height: 14px; text-transform: capitalize; }
.dm-chat-folder { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.dm-chat-n { text-align: right; color: var(--text-2); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dm-chat-tokens { color: var(--text-3); }
@container (max-width: 360px) { .dm-chat-row { grid-template-columns: 18px minmax(0, 1fr) 56px; } .dm-chat-tokens { display: none; } }

/* Month forecast */
.dm-fc { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.dm-fc-track { position: relative; height: 8px; margin-top: 4px; border-radius: 999px; background: color-mix(in srgb, var(--text-3) 18%, transparent); overflow: visible; }
.dm-fc-track i { position: absolute; top: 0; left: 0; height: 100%; display: block; }
.dm-fc-proj { border-radius: 999px; background: color-mix(in srgb, var(--accent-text) 35%, transparent); transition: width 240ms ease; }
.dm-fc-spent { border-radius: 999px; background: var(--accent-text); transition: width 240ms ease; }
.dm-fc-budget { width: 2px; height: 14px !important; top: -3px !important; margin-left: -1px; border-radius: 1px; background: var(--waiting); }
.dm-fc-legend { display: flex; flex-wrap: wrap; gap: 2px 12px; font-size: 11px; line-height: 14px; color: var(--text-3); }
.dm-fc-legend span { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.dm-fc-legend i { width: 8px; height: 8px; border-radius: 2px; flex: none; }
.dm-fc-k-spent { background: var(--accent-text); }
.dm-fc-k-proj { background: color-mix(in srgb, var(--accent-text) 35%, transparent); }
.dm-fc-k-budget { width: 2px !important; height: 10px !important; border-radius: 1px !important; background: var(--waiting); }
.dm-fc-line { margin: 0; font-size: 12px; line-height: 16px; color: var(--text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dm-fc-line.is-over { color: var(--waiting); }
.dm-fc-spark { display: block; margin-top: 2px; }
@media (prefers-reduced-motion: reduce) { .dm-fc-proj, .dm-fc-spent { transition: none; } }
@container (max-width: 380px) { .dm-chat-row { grid-template-columns: 18px minmax(0, 1fr) 56px; } .dm-chat-tokens { display: none; } }
`;
