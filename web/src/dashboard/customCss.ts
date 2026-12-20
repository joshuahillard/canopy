// Styles for ./CustomChart.tsx and ./CustomChartBuilder.tsx. Home injects this next to dashCss.
// Series colors --cc-1..8 live in web/src/tokens.css.
export const customCss = `
.cc-sub { margin: calc(var(--space-1) * -1) 0 var(--space-2); font-size: var(--fs-meta); line-height: 16px; color: var(--text-3); }
.cc-plot { position: relative; min-width: 0; }
.cc-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; }
.cc-skel { display: flex; align-items: flex-end; gap: calc(var(--space-1) / 2); height: 160px; }
.cc-skel span { flex: 1; border-radius: 4px 4px 0 0; background: var(--hover); animation: cc-pulse 1.4s ease-in-out infinite; }
.cc-skel span:nth-child(1) { height: 40%; } .cc-skel span:nth-child(2) { height: 70%; } .cc-skel span:nth-child(3) { height: 55%; } .cc-skel span:nth-child(4) { height: 85%; } .cc-skel span:nth-child(5) { height: 30%; }
@keyframes cc-pulse { 50% { opacity: .5; } }
@media (prefers-reduced-motion: reduce) { .cc-skel span { animation: none; } }

.cc-tip { position: absolute; z-index: 20; pointer-events: none; transform: translate(-50%, calc(-100% - 6px)); white-space: nowrap; max-width: 260px; }

/* Vertical columns and line share a plot area with a y gutter */
.cc-cols, .cc-line, .cc-xaxis, .cc-ygrid { --cc-gutter: 44px; }
.cc-pt i { --cc-dot: 9px; }
.cc-cols, .cc-line, .cc-xaxis { margin-left: var(--cc-gutter); }
.cc-ygrid { position: absolute; left: 0; top: 0; width: 100%; height: 160px; display: flex; flex-direction: column; justify-content: space-between; font-size: var(--fs-quiet); line-height: 12px; color: var(--text-3); pointer-events: none;
  background: linear-gradient(var(--border), var(--border)) var(--cc-gutter) 0 / calc(100% - var(--cc-gutter)) 1px no-repeat, linear-gradient(var(--border), var(--border)) var(--cc-gutter) 50% / calc(100% - var(--cc-gutter)) 1px no-repeat, linear-gradient(var(--border), var(--border)) var(--cc-gutter) 100% / calc(100% - var(--cc-gutter)) 1px no-repeat;
  opacity: .9; }
.cc-ygrid span { width: 40px; text-align: right; background: color-mix(in srgb, var(--raised) 60%, transparent); font-variant-numeric: tabular-nums; transform: translateY(-6px); }
.cc-ygrid span:last-child { transform: translateY(6px); }
.cc-cols { position: relative; display: flex; align-items: stretch; gap: calc(var(--space-1) / 2); height: 160px; margin-bottom: calc(var(--space-4) + var(--space-1) / 2); }
.cc-col { position: relative; flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; justify-content: flex-end; outline: none; }
.cc-col:hover, .cc-col:focus-visible { background: color-mix(in srgb, var(--text) 6%, transparent); }
.cc-col:focus-visible, .cc-row:focus-visible, .cc-pt:focus-visible, .cc-ring circle:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: 1px; }
.cc-stack { display: flex; flex-direction: column; min-height: 1px; gap: calc(var(--space-1) / 2); border-radius: 4px 4px 0 0; overflow: hidden; }
.cc-seg { display: block; min-height: 1px; }
.cc-stack .cc-seg:first-child { border-radius: 4px 4px 0 0; }
.cc-xl { position: absolute; top: calc(100% + 4px); left: 50%; transform: translateX(-50%); font-size: var(--fs-quiet); line-height: 12px; color: var(--text-3); white-space: nowrap; }

.cc-line { position: relative; height: 160px; margin-bottom: calc(var(--space-4) + var(--space-1) / 2); }
.cc-line svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
.cc-guide { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--border-strong, var(--border)); pointer-events: none; }
.cc-pt { position: absolute; top: 0; bottom: 0; outline: none; }
.cc-pt i { position: absolute; left: 50%; width: var(--cc-dot); height: var(--cc-dot); margin: calc(var(--cc-dot) / -2) 0 0 calc(var(--cc-dot) / -2); border-radius: 50%; background: var(--cc-1); border: 2px solid var(--raised); box-sizing: content-box; transition: opacity 80ms; pointer-events: none; }
.cc-pt:focus-visible i { opacity: 1 !important; }
.cc-xaxis { position: relative; height: 0; }
.cc-xaxis span { position: absolute; top: -14px; transform: translateX(-50%); font-size: var(--fs-quiet); line-height: 12px; color: var(--text-3); white-space: nowrap; }

/* Horizontal rows for categories */
.cc-rows { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: calc(var(--space-1) / 2); }
.cc-row { display: grid; grid-template-columns: minmax(70px, 28%) minmax(0, 1fr) auto; align-items: center; gap: var(--space-2); min-height: 26px; padding: 0 var(--space-1); border-radius: 4px; outline: none; }
.cc-row:hover { background: color-mix(in srgb, var(--text) 6%, transparent); }
.cc-rl { font-size: var(--fs-meta); color: var(--text-2); }
.cc-track { display: block; height: 14px; }
.cc-bar { display: flex; height: 100%; gap: calc(var(--space-1) / 2); border-radius: 0 4px 4px 0; overflow: hidden; min-width: 2px; }
.cc-bar .cc-seg { min-width: 1px; }
.cc-bar .cc-seg:last-child { border-radius: 0 4px 4px 0; }
.cc-rv { font-size: var(--fs-meta); font-weight: var(--fw-medium); min-width: 48px; text-align: right; color: var(--text); }

/* Legend */
.cc-legend { list-style: none; margin: var(--space-3) 0 0; padding: 0; display: flex; flex-wrap: wrap; gap: var(--space-1) var(--space-3); font-size: var(--fs-meta); color: var(--text-2); }
.cc-legend li { display: inline-flex; align-items: center; gap: var(--space-2); min-width: 0; max-width: 100%; }
.cc-legend i { width: 8px; height: 8px; border-radius: 2px; flex: none; }
.cc-legend b { font-weight: var(--fw-medium); color: var(--text); margin-left: var(--space-1); }
.cc-donut .cc-legend { flex-direction: column; flex-wrap: nowrap; margin: 0; gap: var(--space-2); min-width: 0; flex: 1 1 180px; max-width: 420px; }
.cc-donut .cc-legend li { display: grid; grid-template-columns: 8px minmax(0, 1fr) auto; width: 100%; }

/* Donut */
.cc-donut { display: flex; align-items: center; gap: var(--space-4); min-width: 0; flex-wrap: wrap; }
.cc-ring { position: relative; width: 160px; height: 160px; flex: none; }
.cc-ring svg { width: 100%; height: 100%; display: block; }
.cc-ring circle { cursor: default; outline: none; }
.cc-ring circle:hover { stroke-width: 16; }
.cc-center { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; pointer-events: none; }
.cc-center b { font-size: var(--fs-page); line-height: 24px; font-weight: var(--fw-semibold); }
.cc-donut .cc-legend li:has(> .cc-leg-btn) { display: block; }
.cc-leg-btn { display: grid; grid-template-columns: 8px minmax(0, 1fr) auto; align-items: center; gap: var(--space-2); width: 100%; font: inherit; color: inherit; background: none; border: 0; padding: calc(var(--space-1) / 2) var(--space-1); margin: 0 calc(var(--space-1) * -1); border-radius: var(--radius-s); text-align: left; cursor: pointer; outline: none; }
span.cc-leg-btn { cursor: default; }
.cc-legend li[data-hot] .cc-leg-btn { background: var(--hover); }
.cc-leg-btn:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: 1px; }
.cc-detail { flex-basis: 100%; display: flex; flex-direction: column; gap: calc(var(--space-1) / 2); font-size: var(--fs-meta); line-height: 16px; color: var(--text-2); }
.cc-detail b { font-weight: var(--fw-medium); color: var(--text); }
.cc-detail-hint { color: var(--text-3); }
.cc-center span { font-size: var(--fs-quiet); color: var(--text-3); max-width: 70%; }

/* Single number */
.cc-number { display: flex; flex-direction: column; gap: var(--space-1); padding: var(--space-2) 0 var(--space-1); }
.cc-number b { font-size: var(--fs-display); line-height: 44px; font-weight: var(--fw-semibold); letter-spacing: -0.5px; }
.cc-number span { font-size: var(--fs-meta); color: var(--text-3); }

/* Builder dialog: the glass comes from GlassOverlay (nk-overlay); only size and layout live here. */
.nk-overlay.cb-dialog { width: min(860px, 92vw); max-height: 76vh; overflow-y: auto; }
.cb-form { display: flex; flex-direction: column; gap: var(--space-4); padding: var(--space-4); }
.cb-h { margin: 0; font-size: var(--fs-title); line-height: 22px; font-weight: var(--fw-semibold); }
.cb-grid { display: grid; grid-template-columns: minmax(300px, 340px) minmax(0, 1fr); gap: var(--space-4); align-items: start; }
@media (max-width: 720px) { .cb-grid { grid-template-columns: minmax(0, 1fr); } }
.cb-fields { display: flex; flex-direction: column; gap: var(--space-3); min-width: 0; }
.cb-field { display: flex; flex-direction: column; gap: var(--space-1); font-size: var(--fs-meta); color: var(--text-2); min-width: 0; }
.cb-field .cb-menu { width: 100%; justify-content: space-between; }
.cb-field input { height: var(--control-h-lg); padding: 0 var(--space-3); font: inherit; font-size: var(--fs-body); color: var(--text); background: var(--glass-fill); border: 1px solid var(--glass-edge); border-radius: var(--radius-s); min-width: 0; }
.cb-field input:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: 1px; }
.cb-seg { display: flex; flex-wrap: nowrap; gap: calc(var(--space-1) / 2); padding: calc(var(--space-1) / 2); border: 1px solid var(--glass-edge); border-radius: var(--radius-s); background: var(--glass-fill); }
.cb-seg button { flex: 1 1 auto; min-width: 0; height: var(--control-h-lg); padding: 0 var(--space-2); border: 0; border-radius: calc(var(--radius-s) - 2px); background: transparent; color: var(--text); font: inherit; font-size: var(--fs-meta); white-space: nowrap; cursor: pointer; }
.cb-seg button:hover:not(:disabled) { background: var(--glass-fill-hover); }
.cb-seg button.is-on { background: var(--pill); font-weight: var(--fw-semibold); box-shadow: var(--glass-highlight), var(--shadow-1); }
.cb-seg button:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: 1px; }
.cb-seg button:disabled { color: var(--text-3); cursor: not-allowed; }
.cb-hint { font-size: var(--fs-meta); color: var(--text-2); }
.cb-preview { --cc-1: var(--accent-fill); min-width: 0; border: 1px solid var(--glass-edge); border-radius: var(--radius-m); padding: var(--space-3); }
.cb-preview .hm-section { margin: 0; }
.cb-actions { display: flex; justify-content: flex-end; gap: var(--space-2); }
.cb-full { margin: 0; font-size: var(--fs-body); color: var(--text); }
`;
