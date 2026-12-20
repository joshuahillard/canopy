// Styles for the dashboard tiles in ./BlockGraph.tsx and ./UsageCharts.tsx. The lead injects this next to homeCss.
export const dashCss = `
.dg-num { font-variant-numeric: tabular-nums; }
.dg-trunc { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }

/* Block graph */
.dg-bg { position: relative; min-width: 0; font-size: var(--fs-meta); line-height: 14px; color: var(--text-3); }
.dg-bg-scroll { overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; }
.dg-bg-svg { display: block; outline: none; }
.dg-bg-svg:focus-visible .dg-bg-cursor { stroke: var(--focus-ring); stroke-width: 2px; }
.dg-bg-cell { shape-rendering: geometricPrecision; }
.dg-bg-cell:hover { stroke: var(--text-2); stroke-width: 1px; }
.dg-bg-foot { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); margin-top: var(--space-2); min-width: 0; }
.dg-bg-summary { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--text-2); }
.dg-bg-legend { display: inline-flex; align-items: center; gap: var(--space-2xs); flex: none; }
.dg-bg-legend i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; }
.dg-bg-legend span { margin: 0 var(--space-2xs); }
.dg-tip {
  position: absolute; z-index: 20; pointer-events: none; transform: translate(-50%, calc(-100% - 8px));
  background: var(--overlay); -webkit-backdrop-filter: var(--overlay-filter); backdrop-filter: var(--overlay-filter);
  border: 1px solid var(--border); border-radius: var(--r-card); box-shadow: var(--overlay-shadow);
  padding: var(--space-half) var(--space-2); font-size: var(--fs-meta); line-height: 15px; color: var(--text); white-space: nowrap; max-width: 260px;
}
.dg-tip b { font-weight: var(--fw-medium); }
.dg-tip.dg-tip-below { transform: translate(-50%, 8px); }
.dg-bg-svg:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 4px; border-radius: 4px; }
.dg-tip-date { color: var(--text-2); }
.dg-tip-detail { color: var(--text-2); margin-top: var(--space-2xs); white-space: normal; }
@supports not (backdrop-filter: blur(1px)) { .dg-tip { background: var(--raised); } }

/* Shared chart tooltip (recharts custom content) */
.dg-chart-tip { border-radius: var(--r-card); padding: var(--space-half) var(--space-2); font-size: var(--fs-meta); line-height: 15px; color: var(--text); }
.dg-chart-tip-h { color: var(--text-2); margin-bottom: var(--space-2xs); }
.dg-chart-tip-row { display: flex; align-items: center; gap: var(--space-half); }
.dg-chart-tip-row i { width: 7px; height: 7px; border-radius: 2px; flex: none; }
.dg-chart-tip-row span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dg-chart-tip-row b { font-weight: var(--fw-medium); font-variant-numeric: tabular-nums; margin-left: var(--space-10); }
.dg-chart-tip-total { border-top: 1px solid var(--border); margin-top: var(--space-2xs); padding-top: var(--space-2xs); }
.dg-chart-tip-over { color: var(--waiting); }

/* Tables and lists */
.dg-table { width: 100%; border-collapse: collapse; font-size: var(--fs-meta); line-height: 16px; table-layout: fixed; }
.dg-table th { font-weight: var(--fw-medium); color: var(--text-3); text-align: right; padding: 0 0 var(--space-half); font-size: var(--fs-meta); white-space: nowrap; }
.dg-table th:first-child, .dg-table td:first-child { text-align: left; }
.dg-table td { padding: var(--space-1) 0; color: var(--text-2); text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; border-top: 1px solid color-mix(in srgb, var(--border) 60%, transparent); }
.dg-table td:not(:first-child) { padding-left: var(--space-10); }
.dg-table tr:first-child td { border-top: 0; }
.dg-table td.dg-name { color: var(--text); overflow: hidden; text-overflow: ellipsis; }
.dg-cell-name { display: inline-flex; align-items: center; gap: var(--space-half); max-width: 100%; }
.dg-cell-name i { width: 8px; height: 8px; border-radius: 2px; flex: none; }
.dg-cell-name span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dg-empty { display: flex; align-items: center; justify-content: center; min-height: 64px; color: var(--text-3); font-size: var(--fs-meta); }

/* Agent outcomes */

/* Folder list */

/* Live strip */
.dg-live { min-width: 0; position: relative; }
.dg-live-svg { display: block; width: 100%; height: 150px; }
.dg-live-plot { display: flex; gap: var(--space-10); padding: var(--space-3); background: color-mix(in srgb, var(--text) 5%, transparent); border: 1px solid color-mix(in srgb, var(--text) 8%, transparent); border-radius: var(--r-card); }
.dg-live-area { position: relative; flex: 1; min-width: 0; }
.dg-live-y { display: flex; flex-direction: column; justify-content: space-between; font-size: var(--fs-meta); line-height: 14px; color: var(--text-3); font-variant-numeric: tabular-nums; text-align: right; min-width: 24px; }
.dg-live-grid { stroke: var(--border); stroke-dasharray: 3 4; }
.dg-live-bar { fill: var(--accent-text); }
.dg-live-bar.is-zero { fill: color-mix(in srgb, var(--text-3) 22%, transparent); }
.dg-live-dot { position: absolute; top: 0; width: 6px; height: 6px; margin-left: calc(var(--space-2xs) * -1); border-radius: 50%; background: var(--accent-text); }
.dg-live-dot::before { content: ""; position: absolute; inset: 0; border-radius: 50%; background: var(--accent-text); opacity: 0.45; animation: dg-pulse 1.8s ease-out infinite; }
@keyframes dg-pulse { 0% { transform: scale(0.6); opacity: 0.5; } 100% { transform: scale(2.8); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .dg-live-dot::before { animation: none; opacity: 0.25; transform: scale(1.8); } }
.dg-live-labels { display: flex; justify-content: space-between; font-size: var(--fs-meta); line-height: 16px; color: var(--text-3); margin: var(--space-half) 0 0 calc(var(--space-3) + var(--space-axis)); }

/* night-dash: data type. IBM Plex Sans for figures, JetBrains Mono for tabular data, scoped to the dashboard. */
@font-face { font-family: "JetBrains Mono"; font-style: normal; font-weight: 100 800; font-display: swap; src: url(fonts/jetbrains-mono.woff2) format("woff2-variations"); }
.hm-page h1, .hm-page .hm-num, .hm-page .dm-fc-big, .hm-page .dt-cache-big { font-family: var(--font-sans); letter-spacing: -0.015em; }
.hm-page .dg-table td:not(:first-child), .hm-page .dm-chat-n,
.hm-page .dg-day-row b, .hm-page .recharts-cartesian-axis-tick text { font-family: "JetBrains Mono", ui-monospace, monospace; font-size: var(--fs-meta); letter-spacing: -0.01em; }

/* Widget chrome: panels, controls, layout picker, repo rows. */
.dg-tile-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: var(--space-1) var(--space-2); min-width: 0; }
.dg-tile-head .hm-label { flex: 1 1 6em; min-width: 0; padding-top: var(--space-1); }
.dg-panel-head { align-items: center; flex-wrap: wrap; row-gap: var(--space-half); }
.dg-panel-meta { gap: var(--space-half) var(--space-10); }
.dg-spark { display: block; margin-top: var(--space-half); }
.dg-panel { container-type: inline-size; }
@container (max-width: 420px) { .dg-table th:nth-child(2), .dg-table .dg-share-cell, .dg-table th:nth-child(5), .dg-table td:nth-child(5) { display: none; } }
.dg-panel-meta { display: inline-flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; min-width: 0; margin-left: auto; white-space: normal; text-align: right; }
.dg-controls { display: inline-flex; align-items: center; gap: var(--space-2); flex-wrap: wrap; justify-content: flex-end; }
/* Segment track and pill mirror .nk-seg: an accent pill with --on-accent text reads at 3:1 or better against the track in both themes.
   Each segment box is the 32 px hit target; the negative margin keeps the 22 px row in the flow and ::before draws the pill. */
.dg-link { border: 0; background: none; padding: 0; color: var(--accent-text); font-size: var(--fs-meta); cursor: pointer; white-space: nowrap; }
.dg-link:hover { text-decoration: underline; }
.dg-budget input { width: 96px; height: 32px; padding: 0 var(--space-2); font-size: var(--fs-meta); border: 1px solid var(--border); border-radius: var(--r-control); background: color-mix(in srgb, var(--text) 6%, transparent); color: var(--text); font-variant-numeric: tabular-nums; }
.dg-budget input[aria-invalid="true"] { border-color: var(--waiting); }
.dg-day { margin-top: var(--space-3); padding: var(--space-3) var(--space-14); border: 1px solid var(--border); border-radius: var(--r-card); background: color-mix(in srgb, var(--text) 5%, transparent); }
.dg-day-head { display: flex; align-items: baseline; gap: var(--space-3); flex-wrap: wrap; font-size: var(--fs-meta); color: var(--text-2); }
.dg-day-head b { font-size: var(--fs-body); font-weight: var(--fw-medium); color: var(--text); }
.dg-day-head .dg-link { margin-left: auto; }
.dg-day-cols { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-4); margin-top: var(--space-10); }
.dg-day-cols h3 { margin: 0 0 var(--space-1); font-size: var(--fs-meta); font-weight: var(--fw-medium); color: var(--text-3); }
.dg-day-row { display: flex; gap: var(--space-10); align-items: baseline; width: 100%; padding: var(--space-2xs) 0; border: 0; background: none; font-size: var(--fs-meta); line-height: 16px; color: var(--text-2); text-align: left; }
.dg-day-row span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dg-day-row b { font-weight: var(--fw-medium); color: var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; }
.dg-day-open { cursor: pointer; border-radius: var(--r-control); padding: var(--space-2xs) var(--space-1); margin: 0 calc(var(--space-1) * -1); width: calc(100% + 8px); }
.dg-day-open:hover { background: var(--hover); color: var(--text); }
.dg-day-open:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: 0; }
@container (max-width: 640px) { .dg-day-cols { grid-template-columns: minmax(0, 1fr); } }
.dm-month-stats { margin-top: var(--space-3); padding: 0; }
.dg-repo-day { grid-column: 1 / -1; }
.dg-commits { list-style: none; margin: var(--space-2) 0 0; padding: 0; display: flex; flex-direction: column; max-height: 260px; overflow-y: auto; }
.dg-commit { display: grid; grid-template-columns: 44px auto minmax(0, 1fr) auto; gap: var(--space-10); align-items: baseline; padding: var(--space-1) 0; font-size: var(--fs-meta); line-height: 16px; color: var(--text-2); border-top: 1px solid color-mix(in srgb, var(--border) 60%, transparent); }
.dg-commit:first-child { border-top: 0; }
.dg-commit-time, .dg-commit-hash { font-family: var(--font-mono, ui-monospace, monospace); font-size: var(--fs-meta); color: var(--text-3); font-variant-numeric: tabular-nums; }
.dg-commit-repo { color: var(--text-3); white-space: nowrap; }
.dg-commit-subject { color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dg-commit:not(:has(.dg-commit-repo)) { grid-template-columns: 44px minmax(0, 1fr) auto; }
.dg-layout-hint { font-size: var(--fs-meta); color: var(--text-3); white-space: nowrap; }
.dg-layout-note { font-size: var(--fs-meta); color: var(--waiting); }
.dg-chart-legend { margin-top: var(--space-half); padding-left: var(--space-axis); }
.dg-above { margin-top: var(--space-1); padding-left: var(--space-axis); white-space: normal; }
.dg-strips { list-style: none; margin: var(--space-1) 0 0; padding: 0; display: flex; flex-direction: column; gap: var(--space-2xs); }
.dg-repo-list, .dg-strips { --dg-n-col: 40px; }
.dg-strip { display: grid; grid-template-columns: var(--dg-name-col) minmax(0, 1fr) var(--dg-n-col); gap: var(--space-3); align-items: center; min-height: 24px; }
.dg-strip-name { border: 0; background: none; padding: var(--space-2xs) var(--space-1); margin-left: calc(var(--space-1) * -1); text-align: left; color: var(--text); font-size: var(--fs-body); cursor: pointer; border-radius: var(--r-control); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dg-strip-name b { font-weight: var(--fw-medium); }
.dg-strip-name:hover { background: var(--hover); }
.dg-strip-name:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: 0; }
.dg-strip-name[aria-expanded="true"]::after { content: ' (daily)'; color: var(--text-3); font-size: var(--fs-meta); }
.dg-strip-n { min-width: 40px; text-align: right; font-size: var(--fs-meta); color: var(--text-2); font-variant-numeric: tabular-nums; }
.dg-week-strip { display: block; width: 100%; height: 12px; }
.dg-wk-0 { fill: var(--cell-empty); }
.dg-wk-1 { fill: color-mix(in srgb, var(--done) 35%, transparent); }
.dg-wk-2 { fill: color-mix(in srgb, var(--done) 55%, transparent); }
.dg-wk-3 { fill: color-mix(in srgb, var(--done) 78%, transparent); }
.dg-wk-4 { fill: var(--done); }
@container (max-width: 560px) { .dg-strip { grid-template-columns: 96px minmax(0, 1fr) 40px; gap: var(--space-2); } }
.dg-summary { display: flex; flex-wrap: wrap; gap: var(--space-2xs) var(--space-4); font-size: var(--fs-meta); line-height: 16px; color: var(--text-2); }
.dg-summary b { font-weight: var(--fw-medium); color: var(--text); font-variant-numeric: tabular-nums; }
.dg-scanning { color: var(--text-3); }
.dg-detail { display: flex; flex-direction: column; gap: var(--space-2xs); margin-top: var(--space-1); min-width: 160px; }
.dg-detail > div { display: flex; justify-content: space-between; gap: var(--space-3); font-size: var(--fs-meta); line-height: 15px; color: var(--text-2); }
.dg-detail b { font-weight: var(--fw-medium); color: var(--text); font-variant-numeric: tabular-nums; }
.dg-detail-sub { border-top: 1px solid var(--border); padding-top: var(--space-2xs); margin-top: var(--space-2xs); }
.dg-pending { min-height: 96px; display: flex; align-items: center; justify-content: center; text-align: center; }
.dg-basis { white-space: normal; color: var(--text-3); margin-top: auto; }
.dg-repo-list { display: flex; flex-direction: column; gap: var(--space-10); }
.dg-repo-row { display: grid; grid-template-columns: var(--dg-name-col) minmax(0, 1fr) var(--dg-n-col); align-items: center; gap: var(--space-3); }
.dg-repo-name { display: flex; flex-direction: column; gap: var(--space-2xs); min-width: 0; }
.dg-repo-name b { font-size: var(--fs-body); font-weight: var(--fw-medium); color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dg-repo-name span { font-size: var(--fs-meta); color: var(--text-3); font-variant-numeric: tabular-nums; }
.dg-more { align-self: flex-start; border: 1px solid var(--border); border-radius: var(--r-control); background: color-mix(in srgb, var(--text) 6%, transparent); color: var(--text-2); font-size: var(--fs-meta); min-height: 32px; padding: var(--space-half) var(--space-10); cursor: pointer; }
.dg-more:hover { background: var(--hover); color: var(--text); }
.dg-link:focus-visible, .dg-more:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: var(--focus-ring-offset); }
.dg-layout { display: inline-flex; align-items: center; gap: var(--space-2); }
.dg-layout label { display: inline-flex; align-items: center; gap: var(--space-half); }
.dg-layout-form { display: inline-flex; align-items: center; gap: var(--space-half); }
.dg-layout-form input { height: 34px; width: 180px; padding: 0 var(--space-10); font-size: var(--fs-body); border: 1px solid var(--border); border-radius: var(--r-control); background: color-mix(in srgb, var(--text) 6%, transparent); color: var(--text); }
.dg-layout-form input[aria-invalid="true"] { border-color: var(--waiting); }
@container (max-width: 560px) { .dg-repo-row { grid-template-columns: minmax(0, 1fr); gap: var(--space-2xs); } .dg-repo-name { flex-direction: row; gap: var(--space-2); align-items: baseline; } }

/* Page width and slab labels: the 2560 dashboard fills the window, and labels read at primary text. */
.hm-page.dg-page { max-width: var(--dg-page-max); }
.hm-page .dg-slab-word { color: var(--text); }

/* Home controls: kit Segmented and Menu in the header toolbar. */
.hm-range-seg { flex: none; }
.hm-more { margin-top: var(--space-2); }

/* Info icon and its tooltip: opens on hover and keyboard focus, solid surface so it reads in dark and light. */
.dg-title { display: inline-flex; align-items: baseline; min-width: 0; }
.dg-title .dg-info { align-self: center; }
.dg-info { display: inline-flex; align-items: center; margin-left: var(--space-half); vertical-align: middle; }
.dg-info-btn { --dot: 18px; position: relative; isolation: isolate; width: var(--control-h-lg); height: var(--control-h-lg); margin: calc((var(--dot) - var(--control-h-lg)) / 2); padding: 0; border: 0; background: transparent; color: var(--text-primary); font: italic var(--fw-semibold) var(--fs-meta)/1 var(--font-ui); cursor: help; display: inline-flex; align-items: center; justify-content: center; }
.dg-info-btn::before { content: ""; position: absolute; z-index: -1; inset: calc((var(--control-h-lg) - var(--dot)) / 2); border-radius: 50%; border: 1px solid var(--border-strong); }
.dg-info-btn:hover { color: var(--text); }
.dg-info-btn:hover::before { background: var(--hover); }
.dg-info-btn:focus-visible { outline: 2px solid var(--focus-ring); outline-offset: 2px; }
.dg-info-tip { position: fixed; z-index: 60; transform: translateX(-50%); width: max-content; max-width: 280px; padding: var(--space-2) var(--space-10); border-radius: var(--r-card); color: var(--text); font: 400 var(--fs-meta)/17px inherit; font-family: inherit; white-space: normal; text-align: left; pointer-events: none; }
.dg-info-tip[hidden] { display: none; }
.dg-scanning { color: var(--text-3); font-size: var(--fs-meta); }
/* Cloud agent runs: name, source, status, start and duration in aligned columns. */
.dg-runs { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--space-half); font-size: var(--fs-meta); line-height: 16px; }
.dg-runs li { display: grid; grid-template-columns: minmax(0, 1fr) minmax(4rem, 7rem) 5.5rem minmax(7rem, 12rem); gap: var(--space-3); align-items: baseline; }
.dg-runs a { color: var(--accent-text); }
.dg-run-name { color: var(--text); }
.dg-run-meta { color: var(--text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.dg-run-meta.is-time { text-align: right; }
@container (max-width: 560px) { .dg-runs li { grid-template-columns: minmax(0, 1fr) 5.5rem; } .dg-runs li > :nth-child(2), .dg-runs li > :nth-child(4) { display: none; } }
/* Today summary */
.dts { display: flex; flex-direction: column; gap: var(--space-3); min-width: 0; }
.dts-nums { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-3); }
.dts-nums div { display: flex; flex-direction: column; min-width: 0; }
.dts-n { font-size: var(--fs-num-md); line-height: 32px; font-weight: var(--fw-medium); color: var(--text); font-variant-numeric: tabular-nums; }
.dts-nums span { font-size: var(--fs-meta); line-height: 16px; color: var(--text-3); }
.dts-strip { display: grid; grid-template-columns: repeat(24, minmax(0, 1fr)); gap: var(--space-2xs); height: 56px; align-items: end; }
.dts-col { display: flex; align-items: flex-end; height: 100%; }
.dts-col i { display: block; width: 100%; border-radius: 4px 4px 0 0; background: var(--accent-text); }
.dts-col.is-future i { background: color-mix(in srgb, var(--text-3) 30%, transparent); }
.dts-col:hover i { filter: brightness(1.2); }
.dts-axis { display: flex; justify-content: space-between; margin-top: var(--space-1); font-size: var(--fs-meta); line-height: 14px; color: var(--text-3); }
.dts-tip { margin: var(--space-2xs) 0 0; min-height: 16px; font-size: var(--fs-meta); line-height: 16px; color: var(--text-2); }
.dts-changes ul { margin: var(--space-1) 0 0; padding: 0; list-style: none; font-size: var(--fs-meta); line-height: 16px; color: var(--text-2); }
.dts-changes li { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dts-changes b { font-weight: var(--fw-medium); color: var(--text); }

/* Cost by project or folder */
.dg-basis { margin: var(--space-2) 0 0; font-size: var(--fs-meta); line-height: 16px; color: var(--text-3); }
.dcb-note { margin: var(--space-2) 0 0; font-size: var(--fs-meta); line-height: 16px; color: var(--text-3); }
`;
