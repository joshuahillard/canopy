// Styles for the dashboard tiles in ./BlockGraph.tsx and ./UsageCharts.tsx. The lead injects this next to homeCss.
export const dashCss = `
.dg-num { font-variant-numeric: tabular-nums; }
.dg-trunc { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }

/* Block graph */
.dg-bg { position: relative; min-width: 0; font-size: 12px; line-height: 14px; color: var(--text-3); }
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
  padding: 5px 8px; font-size: 12px; line-height: 15px; color: var(--text); white-space: nowrap; max-width: 260px;
}
.dg-tip b { font-weight: 500; }
.dg-tip.dg-tip-below { transform: translate(-50%, 8px); }
.dg-bg-svg:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 4px; border-radius: 4px; }
.dg-tip-date { color: var(--text-2); }
.dg-tip-detail { color: var(--text-2); margin-top: 2px; white-space: normal; }
@supports not (backdrop-filter: blur(1px)) { .dg-tip { background: var(--raised); } }

/* Shared chart tooltip (recharts custom content) */
.dg-chart-tip { background: var(--overlay); -webkit-backdrop-filter: var(--overlay-filter); backdrop-filter: var(--overlay-filter); border: 1px solid var(--border); border-radius: 8px; box-shadow: var(--overlay-shadow); padding: 5px 8px; font-size: 12px; line-height: 15px; color: var(--text); }
.dg-chart-tip-h { color: var(--text-2); margin-bottom: 2px; }
.dg-chart-tip-row { display: flex; align-items: center; gap: 6px; }
.dg-chart-tip-row i { width: 7px; height: 7px; border-radius: 2px; flex: none; }
.dg-chart-tip-row span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dg-chart-tip-row b { font-weight: 500; font-variant-numeric: tabular-nums; margin-left: 10px; }
.dg-chart-tip-total { border-top: 1px solid var(--border); margin-top: 3px; padding-top: 3px; }
.dg-chart-tip-over { color: var(--waiting); }

/* Tables and lists */
.dg-table { width: 100%; border-collapse: collapse; font-size: 12px; line-height: 16px; table-layout: fixed; }
.dg-table th { font-weight: 500; color: var(--text-3); text-align: right; padding: 0 0 6px; font-size: 12px; white-space: nowrap; }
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
.dg-agents { display: grid; grid-template-columns: minmax(64px, 132px) minmax(32px, 1fr) 40px max-content; gap: 8px 10px; align-items: center; font-size: 12px; line-height: 16px; }
.dg-agent { display: contents; }
.dg-agent-name { color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dg-agent-bar { display: flex; height: 6px; border-radius: 999px; overflow: hidden; background: color-mix(in srgb, var(--text-3) 18%, transparent); gap: 1px; }
.dg-agent-bar i { display: block; height: 100%; }
.dg-agent-ok { background: color-mix(in srgb, var(--text-3) 70%, transparent); }
.dg-agent-failed { background: var(--danger, var(--stale)); }
.dg-agent-pct { text-align: right; color: var(--text); font-variant-numeric: tabular-nums; }
.dg-agent-counts { text-align: right; color: var(--text-3); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dg-agent-counts b { font-weight: 500; color: var(--text-2); }
.dg-agent-counts .is-failed { color: var(--danger, var(--stale)); }

/* Folder list */
.dg-folders { display: flex; flex-direction: column; gap: 6px; font-size: 12px; line-height: 16px; }
.dg-folder { display: grid; grid-template-columns: minmax(0, 1fr) minmax(48px, 88px) 52px 84px; gap: 10px; align-items: center; min-width: 0; }
.dg-folders.no-cost .dg-folder { grid-template-columns: minmax(0, 1fr) minmax(48px, 120px) 52px; }
.dg-folder-path { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-3); direction: rtl; text-align: left; }
.dg-folder-path bdi { direction: ltr; unicode-bidi: isolate; }
.dg-folder-path b { font-weight: 500; color: var(--text); }
.dg-folder-n { text-align: right; color: var(--text-2); font-variant-numeric: tabular-nums; white-space: nowrap; }

/* Live strip */
.dg-live { min-width: 0; position: relative; }
.dg-live-svg { display: block; width: 100%; height: 150px; }
.dg-live-plot { display: flex; gap: 10px; padding: var(--space-3); background: var(--surface); border-radius: var(--radius-m); box-shadow: var(--shadow-1); }
.dg-live-area { position: relative; flex: 1; min-width: 0; }
.dg-live-y { display: flex; flex-direction: column; justify-content: space-between; font-size: 12px; line-height: 14px; color: var(--text-3); font-variant-numeric: tabular-nums; text-align: right; min-width: 24px; }
.dg-live-grid { stroke: var(--border); stroke-dasharray: 3 4; }
.dg-live-bar { fill: var(--accent-text); }
.dg-live-bar.is-zero { fill: color-mix(in srgb, var(--text-3) 22%, transparent); }
.dg-live-dot { position: absolute; top: 0; width: 6px; height: 6px; margin-left: -3px; border-radius: 50%; background: var(--accent-text); }
.dg-live-dot::before { content: ""; position: absolute; inset: 0; border-radius: 50%; background: var(--accent-text); opacity: 0.45; animation: dg-pulse 1.8s ease-out infinite; }
@keyframes dg-pulse { 0% { transform: scale(0.6); opacity: 0.5; } 100% { transform: scale(2.8); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .dg-live-dot::before { animation: none; opacity: 0.25; transform: scale(1.8); } }
.dg-live-labels { display: flex; justify-content: space-between; font-size: 12px; line-height: 16px; color: var(--text-3); margin: 6px 0 0 calc(var(--space-3) + 34px); }

/* night-dash: data type. Inter Tight for figures, JetBrains Mono for tabular data, scoped to the dashboard. */
@font-face { font-family: "Inter Tight"; font-style: normal; font-weight: 100 900; font-display: swap; src: url(fonts/inter-tight.woff2) format("woff2-variations"); }
@font-face { font-family: "JetBrains Mono"; font-style: normal; font-weight: 100 800; font-display: swap; src: url(fonts/jetbrains-mono.woff2) format("woff2-variations"); }
.hm-page h1, .hm-page .hm-num, .hm-page .dm-fc-big, .hm-page .dt-cache-big { font-family: "Inter Tight", var(--font-sans); letter-spacing: -0.015em; }
.hm-page .dg-table td:not(:first-child), .hm-page .dg-agent-counts, .hm-page .dg-agent-pct, .hm-page .dm-chat-n, .hm-page .dt-tool-n, .hm-page .dt-tool-err,
.hm-page .dg-folder-n, .hm-page .dg-day-row b, .hm-page .recharts-cartesian-axis-tick text { font-family: "JetBrains Mono", ui-monospace, monospace; font-size: 12px; letter-spacing: -0.01em; }

/* Widget chrome: panels, controls, layout picker, repo rows. */
.dg-tile-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 4px 8px; min-width: 0; }
.dg-tile-head .hm-label { flex: 1 1 6em; min-width: 0; padding-top: 4px; }
.dg-panel-head { align-items: center; flex-wrap: wrap; row-gap: 6px; }
.dg-panel-meta { gap: 6px 10px; }
.dg-spark { display: block; margin-top: 6px; }
.dg-panel { container-type: inline-size; }
@container (max-width: 420px) { .dg-table th:nth-child(2), .dg-table .dg-share-cell, .dg-table th:nth-child(5), .dg-table td:nth-child(5) { display: none; } }
.dg-range { height: 32px; font-size: 12px; padding: 0 4px; color: var(--text-2); flex: none; }
.dg-panel-meta { display: inline-flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; min-width: 0; margin-left: auto; white-space: normal; text-align: right; }
.dg-controls { display: inline-flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
/* Segment track and pill mirror .nk-seg: an accent pill with --on-accent text reads at 3:1 or better against the track in both themes.
   Each segment box is the 32 px hit target; the negative margin keeps the 22 px row in the flow and ::before draws the pill. */
.dg-seg { display: inline-flex; padding: 2px; gap: 2px; border: 1px solid var(--border-strong); border-radius: var(--radius-s); background: var(--raised); }
.dg-seg button { position: relative; isolation: isolate; height: 32px; margin: -5px 0; padding: 0 8px; border: 0; background: transparent; color: var(--text-2); font-size: 12px; cursor: pointer; }
.dg-seg button::before { content: ""; position: absolute; inset: 5px 0; z-index: -1; border-radius: calc(var(--radius-s) - 2px); }
.dg-seg button:hover { color: var(--text); }
.dg-seg button.is-on { color: var(--on-accent); }
.dg-seg button.is-on::before { background: var(--accent-fill); }
.dg-seg button:focus-visible { outline: none; }
.dg-seg button:focus-visible::before, .dg-link:focus-visible, .dg-more:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: 1px; }
.dg-link { border: 0; background: none; padding: 0; color: var(--accent-text); font-size: 12px; cursor: pointer; white-space: nowrap; }
.dg-link:hover { text-decoration: underline; }
.dg-budget input { width: 96px; height: 32px; padding: 0 8px; font-size: 12px; border: 1px solid var(--border); border-radius: var(--radius-s); background: var(--surface); color: var(--text); font-variant-numeric: tabular-nums; }
.dg-budget input[aria-invalid="true"] { border-color: var(--waiting); }
.dg-day { margin-top: 12px; padding: 12px 14px; border: 1px solid var(--border); border-radius: var(--radius-m); background: var(--raised); }
.dg-day-head { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; font-size: 12px; color: var(--text-2); }
.dg-day-head b { font-size: 13px; font-weight: 500; color: var(--text); }
.dg-day-head .dg-link { margin-left: auto; }
.dg-day-cols { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; margin-top: 10px; }
.dg-day-cols h3 { margin: 0 0 4px; font-size: 12px; font-weight: 500; color: var(--text-3); }
.dg-day-row { display: flex; gap: 10px; align-items: baseline; width: 100%; padding: 3px 0; border: 0; background: none; font-size: 12px; line-height: 16px; color: var(--text-2); text-align: left; }
.dg-day-row span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dg-day-row b { font-weight: 500; color: var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dg-day-open { cursor: pointer; border-radius: var(--radius-s); padding: 3px 4px; margin: 0 -4px; width: calc(100% + 8px); }
.dg-day-open:hover { background: var(--hover); color: var(--text); }
.dg-day-open:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: 0; }
@container (max-width: 640px) { .dg-day-cols { grid-template-columns: minmax(0, 1fr); } }
.dm-month-stats { margin-top: 12px; padding: 0; }
.hm-dash-actions button:disabled { opacity: 0.5; cursor: not-allowed; }
.dg-repo-day { grid-column: 1 / -1; }
.dg-commits { list-style: none; margin: 8px 0 0; padding: 0; display: flex; flex-direction: column; max-height: 260px; overflow-y: auto; }
.dg-commit { display: grid; grid-template-columns: 44px auto minmax(0, 1fr) auto; gap: 10px; align-items: baseline; padding: 4px 0; font-size: 12px; line-height: 16px; color: var(--text-2); border-top: 1px solid color-mix(in srgb, var(--border) 60%, transparent); }
.dg-commit:first-child { border-top: 0; }
.dg-commit-time, .dg-commit-hash { font-family: var(--font-mono, ui-monospace, monospace); font-size: 12px; color: var(--text-3); font-variant-numeric: tabular-nums; }
.dg-commit-repo { color: var(--text-3); white-space: nowrap; }
.dg-commit-subject { color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dg-commit:not(:has(.dg-commit-repo)) { grid-template-columns: 44px minmax(0, 1fr) auto; }
.dg-layout-hint { font-size: 12px; color: var(--text-3); white-space: nowrap; }
.dg-layout-note { font-size: 12px; color: var(--waiting); }
.dg-chart-legend { margin-top: 6px; padding-left: 36px; }
.dg-above { margin-top: 4px; padding-left: 36px; white-space: normal; }
.hm-dash-actions .dg-layout-action { background: none; border-color: transparent; color: var(--text-2); padding: 8px 6px; }
.hm-dash-actions .dg-layout-action:hover { background: var(--hover); color: var(--text); }
.dg-strips { list-style: none; margin: 4px 0 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.dg-strip { display: grid; grid-template-columns: 148px minmax(0, 583px) 56px; justify-content: start; gap: 12px; align-items: center; min-height: 24px; }
.dg-strip-name { border: 0; background: none; padding: 2px 4px; margin-left: -4px; text-align: left; color: var(--text); font-size: 13px; cursor: pointer; border-radius: var(--radius-s); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dg-strip-name b { font-weight: 500; }
.dg-strip-name:hover { background: var(--hover); }
.dg-strip-name:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: 0; }
.dg-strip-name[aria-expanded="true"]::after { content: ' (daily)'; color: var(--text-3); font-size: 12px; }
.dg-strip-n { text-align: right; font-size: 12px; color: var(--text-2); font-variant-numeric: tabular-nums; }
.dg-week-strip { display: block; width: 100%; height: 12px; }
.dg-wk-0 { fill: color-mix(in srgb, var(--text-3) 14%, transparent); }
.dg-wk-1 { fill: color-mix(in srgb, var(--done) 35%, transparent); }
.dg-wk-2 { fill: color-mix(in srgb, var(--done) 55%, transparent); }
.dg-wk-3 { fill: color-mix(in srgb, var(--done) 78%, transparent); }
.dg-wk-4 { fill: var(--done); }
@container (max-width: 560px) { .dg-strip { grid-template-columns: 96px minmax(0, 1fr) 40px; gap: 8px; } }
.dg-summary { display: flex; flex-wrap: wrap; gap: 2px 16px; font-size: 12px; line-height: 16px; color: var(--text-2); }
.dg-summary b { font-weight: 500; color: var(--text); font-variant-numeric: tabular-nums; }
.dg-scanning { color: var(--text-3); }
.dg-detail { display: flex; flex-direction: column; gap: 2px; margin-top: 4px; min-width: 160px; }
.dg-detail > div { display: flex; justify-content: space-between; gap: 12px; font-size: 12px; line-height: 15px; color: var(--text-2); }
.dg-detail b { font-weight: 500; color: var(--text); font-variant-numeric: tabular-nums; }
.dg-detail-sub { border-top: 1px solid var(--border); padding-top: 3px; margin-top: 2px; }
.dg-pending { min-height: 96px; display: flex; align-items: center; justify-content: center; text-align: center; }
.dg-basis { white-space: normal; color: var(--text-3); margin-top: auto; }
.dg-repo-list { display: flex; flex-direction: column; gap: 10px; }
.dg-repo-row { display: grid; grid-template-columns: 148px minmax(0, 1fr); align-items: start; gap: 12px; }
.dg-repo-name { display: flex; flex-direction: column; gap: 1px; min-width: 0; padding-top: 14px; }
.dg-repo-name b { font-size: 13px; font-weight: 500; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dg-repo-name span { font-size: 12px; color: var(--text-3); font-variant-numeric: tabular-nums; }
.dg-more { align-self: flex-start; border: 1px solid var(--border); border-radius: var(--radius-s); background: var(--raised); color: var(--text-2); font-size: 12px; min-height: 32px; padding: 5px 10px; cursor: pointer; }
.dg-more:hover { background: var(--hover); color: var(--text); }
.dg-layout { display: inline-flex; align-items: center; gap: 8px; }
.dg-layout label { display: inline-flex; align-items: center; gap: 6px; }
.dg-layout-label { font-size: 12px; color: var(--text-3); }
.dg-layout-select { height: 34px; font-size: 13px; }
.dg-layout-form { display: inline-flex; align-items: center; gap: 6px; }
.dg-layout-form input { height: 34px; width: 180px; padding: 0 10px; font-size: 13px; border: 1px solid var(--border); border-radius: var(--radius-s); background: var(--surface); color: var(--text); }
.dg-layout-form input[aria-invalid="true"] { border-color: var(--waiting); }
.dg-layout-form button:disabled { opacity: 0.5; cursor: not-allowed; }
@container (max-width: 560px) { .dg-repo-row { grid-template-columns: minmax(0, 1fr); gap: 2px; } .dg-repo-name { padding-top: 0; flex-direction: row; gap: 8px; align-items: baseline; } }

/* Home controls: range segments and the layout menu. */
.hm-range-seg { flex: none; }
.hm-menu { position: relative; display: inline-flex; }
.hm-menu > button { display: inline-flex; align-items: center; gap: 6px; height: 34px; padding: 0 10px; border: 1px solid var(--border); border-radius: var(--radius-s); background: var(--raised); color: var(--text-2); font-size: 13px; cursor: pointer; }
.hm-menu > button:hover { background: var(--hover); color: var(--text); }
.hm-menu > .hm-menu-icon { width: 34px; padding: 0; justify-content: center; }
.hm-menu > button:focus-visible, .hm-menu-pop button:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: 1px; }
.hm-menu-pop { position: absolute; right: 0; top: calc(100% + 6px); z-index: 20; min-width: 200px; padding: 6px; display: flex; flex-direction: column; background: var(--raised); border: 1px solid var(--border); border-radius: var(--radius-m); box-shadow: var(--shadow-2); }
.hm-menu-pop button { display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 10px; border: 0; border-radius: var(--radius-s); background: transparent; color: var(--text); font-size: 13px; text-align: left; white-space: nowrap; cursor: pointer; }
.hm-menu-pop button:hover { background: var(--hover); }
.hm-menu-check { width: 14px; display: inline-flex; color: var(--accent-text); }
.hm-menu-pop .hm-menu-edit { margin-top: 4px; border-top: 1px solid var(--border); border-radius: 0 0 var(--radius-s) var(--radius-s); padding-top: 10px; }
.hm-more { margin-top: var(--space-2); }
.hm-dash-actions .dg-seg button { border: 0; background: transparent; padding: 0 10px; font-size: 12px; color: var(--text-2); }
.hm-dash-actions .dg-seg button.is-on { color: var(--on-accent); }
.hm-dash-actions .dg-seg button:hover { background: transparent; }
.hm-dash-actions .hm-menu-pop button { border: 0; background: transparent; padding: 8px 10px; }
.hm-dash-actions .hm-menu-pop button:hover { background: var(--hover); }

/* Info icon and its tooltip: opens on hover and keyboard focus, solid surface so it reads in dark and light. */
.dg-title { display: inline-flex; align-items: baseline; min-width: 0; }
.dg-title .dg-info { align-self: center; }
.dg-info { display: inline-flex; align-items: center; margin-left: 6px; vertical-align: middle; }
.dg-info-btn { width: 18px; height: 18px; padding: 0; border-radius: 50%; border: 1px solid var(--border-strong); background: transparent; color: var(--text-2); font: italic 600 12px/1 serif; cursor: help; display: inline-flex; align-items: center; justify-content: center; }
.dg-info-btn:hover { color: var(--text); background: var(--hover); }
.dg-info-btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.dg-info-tip { position: fixed; z-index: 60; transform: translateX(-50%); width: max-content; max-width: 280px; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border-strong); background: var(--raised); box-shadow: var(--overlay-shadow); color: var(--text); font: 400 12px/17px inherit; font-family: inherit; white-space: normal; text-align: left; pointer-events: none; }
.dg-info-tip[hidden] { display: none; }
.dg-scanning { color: var(--text-3); font-size: 12px; }
/* Today summary */
.dts { display: flex; flex-direction: column; gap: var(--space-3); min-width: 0; }
.dts-nums { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.dts-nums div { display: flex; flex-direction: column; min-width: 0; }
.dts-n { font-size: 28px; line-height: 32px; font-weight: 500; color: var(--text); font-variant-numeric: tabular-nums; }
.dts-nums span { font-size: 12px; line-height: 16px; color: var(--text-3); }
.dts-strip { display: grid; grid-template-columns: repeat(24, minmax(0, 1fr)); gap: 2px; height: 56px; align-items: end; }
.dts-col { display: flex; align-items: flex-end; height: 100%; }
.dts-col i { display: block; width: 100%; border-radius: 4px 4px 0 0; background: var(--accent-text); }
.dts-col.is-future i { background: color-mix(in srgb, var(--text-3) 30%, transparent); }
.dts-col:hover i { filter: brightness(1.2); }
.dts-axis { display: flex; justify-content: space-between; margin-top: 4px; font-size: 12px; line-height: 14px; color: var(--text-3); }
.dts-tip { margin: 2px 0 0; min-height: 16px; font-size: 12px; line-height: 16px; color: var(--text-2); }
.dts-bar { display: flex; gap: 2px; height: 10px; }
.dts-bar i { display: block; height: 100%; min-width: 2px; border-radius: 4px; }
.dts-changes ul { margin: 4px 0 0; padding: 0; list-style: none; font-size: 12px; line-height: 16px; color: var(--text-2); }
.dts-changes li { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dts-changes b { font-weight: 500; color: var(--text); }

/* Cost by project or folder */
.dcb { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 6px; min-width: 0; font-size: 12px; line-height: 16px; }
.dcb li { display: grid; grid-template-columns: minmax(80px, 34%) minmax(0, 1fr) auto; align-items: center; column-gap: 10px; min-width: 0; padding: 2px 4px; border-radius: var(--radius-s); }
.dcb li:hover { background: var(--hover); }
.dcb li:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: 1px; }
.dcb-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text); }
.dcb-bar { height: 8px; }
.dcb-bar i { display: block; height: 100%; border-radius: 0 4px 4px 0; background: var(--accent-text); }
.dcb-n { text-align: right; color: var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dcb-note { margin: 8px 0 0; font-size: 12px; line-height: 16px; color: var(--text-3); }
.dg-basis { margin: 8px 0 0; font-size: 12px; line-height: 16px; color: var(--text-3); }
`;
