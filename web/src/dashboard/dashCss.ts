// Styles for the dashboard tiles in ./BlockGraph.tsx and ./UsageCharts.tsx. The lead injects this next to homeCss.
export const dashCss = `
.dg-num { font-variant-numeric: tabular-nums; }
.dg-trunc { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }

/* Block graph */
.dg-bg { position: relative; min-width: 0; font-size: 11px; line-height: 14px; color: var(--text-3); }
.dg-bg-scroll { overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; }
.dg-bg-svg { display: block; outline: none; }
.dg-bg-svg:focus-visible .dg-bg-cursor { stroke: var(--focus-ring); stroke-width: 2px; }
.dg-bg-cell { shape-rendering: geometricPrecision; }
.dg-bg-cell:hover { stroke: var(--text-2); stroke-width: 1px; }
.dg-bg-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 8px; min-width: 0; }
.dg-bg-summary { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-2); }
.dg-bg-legend { display: inline-flex; align-items: center; gap: 3px; flex: none; }
.dg-bg-legend i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; }
.dg-bg-legend span { margin: 0 2px; }
.dg-tip {
  position: absolute; z-index: 20; pointer-events: none; transform: translate(-50%, calc(-100% - 8px));
  background: var(--overlay); -webkit-backdrop-filter: var(--overlay-filter); backdrop-filter: var(--overlay-filter);
  border: 1px solid var(--border); border-radius: 8px; box-shadow: var(--overlay-shadow);
  padding: 5px 8px; font-size: 11px; line-height: 15px; color: var(--text); white-space: nowrap; max-width: 260px;
}
.dg-tip b { font-weight: 500; }
.dg-tip-date { color: var(--text-2); }
.dg-tip-detail { color: var(--text-2); margin-top: 2px; white-space: normal; }
@supports not (backdrop-filter: blur(1px)) { .dg-tip { background: var(--raised); } }

/* Shared chart tooltip (recharts custom content) */
.dg-chart-tip { background: var(--overlay); -webkit-backdrop-filter: var(--overlay-filter); backdrop-filter: var(--overlay-filter); border: 1px solid var(--border); border-radius: 8px; box-shadow: var(--overlay-shadow); padding: 5px 8px; font-size: 11px; line-height: 15px; color: var(--text); }
.dg-chart-tip-h { color: var(--text-2); margin-bottom: 2px; }
.dg-chart-tip-row { display: flex; align-items: center; gap: 6px; }
.dg-chart-tip-row i { width: 7px; height: 7px; border-radius: 2px; flex: none; }
.dg-chart-tip-row span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dg-chart-tip-row b { font-weight: 500; font-variant-numeric: tabular-nums; margin-left: 10px; }
.dg-chart-tip-total { border-top: 1px solid var(--border); margin-top: 3px; padding-top: 3px; }
.dg-chart-tip-over { color: var(--waiting); }

/* Tables and lists */
.dg-table { width: 100%; border-collapse: collapse; font-size: 12px; line-height: 16px; table-layout: fixed; }
.dg-table th { font-weight: 500; color: var(--text-3); text-align: right; padding: 0 0 6px; font-size: 11px; white-space: nowrap; }
.dg-table th:first-child, .dg-table td:first-child { text-align: left; }
.dg-table td { padding: 4px 0; color: var(--text-2); text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; border-top: 1px solid color-mix(in srgb, var(--border) 60%, transparent); }
.dg-table td:not(:first-child) { padding-left: 10px; }
.dg-table tr:first-child td { border-top: 0; }
.dg-table td.dg-name { color: var(--text); overflow: hidden; text-overflow: ellipsis; }
.dg-cell-name { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; }
.dg-cell-name i { width: 8px; height: 8px; border-radius: 2px; flex: none; }
.dg-cell-name span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dg-share { height: 4px; border-radius: 999px; background: color-mix(in srgb, var(--text-3) 18%, transparent); overflow: hidden; min-width: 40px; }
.dg-share > i { display: block; height: 100%; border-radius: 999px; background: var(--accent-text); }
.dg-share-cell { vertical-align: middle; }
.dg-empty { display: flex; align-items: center; justify-content: center; min-height: 64px; color: var(--text-3); font-size: 12px; }

/* Agent outcomes */
.dg-agents { display: flex; flex-direction: column; gap: 8px; font-size: 12px; line-height: 16px; }
.dg-agent { display: grid; grid-template-columns: minmax(64px, 120px) 1fr 44px minmax(64px, auto); gap: 10px; align-items: center; min-width: 0; }
.dg-agent-name { color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dg-agent-bar { display: flex; height: 6px; border-radius: 999px; overflow: hidden; background: color-mix(in srgb, var(--text-3) 18%, transparent); gap: 1px; }
.dg-agent-bar i { display: block; height: 100%; }
.dg-agent-ok { background: var(--done); }
.dg-agent-failed { background: var(--danger, var(--stale)); }
.dg-agent-pct { text-align: right; color: var(--text); font-variant-numeric: tabular-nums; }
.dg-agent-counts { text-align: right; color: var(--text-3); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dg-agent-counts b { font-weight: 500; color: var(--text-2); }
.dg-agent-counts .is-failed { color: var(--danger, var(--stale)); }

/* Folder list */
.dg-folders { display: flex; flex-direction: column; gap: 6px; font-size: 12px; line-height: 16px; }
.dg-folder { display: grid; grid-template-columns: minmax(0, 1fr) minmax(48px, 88px) 52px 56px; gap: 10px; align-items: center; min-width: 0; }
.dg-folder-path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-3); direction: rtl; text-align: left; }
.dg-folder-path bdi { direction: ltr; unicode-bidi: isolate; }
.dg-folder-path b { font-weight: 500; color: var(--text); }
.dg-folder-n { text-align: right; color: var(--text-2); font-variant-numeric: tabular-nums; white-space: nowrap; }

/* Live strip */
.dg-live { min-width: 0; position: relative; }
.dg-live-svg { display: block; width: 100%; height: 28px; }
.dg-live-bar { fill: var(--accent-text); }
.dg-live-bar.is-zero { fill: color-mix(in srgb, var(--text-3) 22%, transparent); }
.dg-live-dot { position: absolute; top: 0; width: 6px; height: 6px; margin-left: -3px; border-radius: 50%; background: var(--accent-text); }
.dg-live-dot::before { content: ""; position: absolute; inset: 0; border-radius: 50%; background: var(--accent-text); opacity: 0.45; animation: dg-pulse 1.8s ease-out infinite; }
@keyframes dg-pulse { 0% { transform: scale(0.6); opacity: 0.5; } 100% { transform: scale(2.8); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .dg-live-dot::before { animation: none; opacity: 0.25; transform: scale(1.8); } }
.dg-live-labels { display: flex; justify-content: space-between; font-size: 10px; line-height: 12px; color: var(--text-3); margin-top: 3px; }
`;
