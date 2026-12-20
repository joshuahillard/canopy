// Styles for ./Skeletons.tsx. Inject next to dashCss. Shapes are a 12% tint of --text-3 on the panel;
// one sheen sweeps the whole skeleton every 1.6 s and stops under prefers-reduced-motion.
export const skeletonCss = `
.dk { position: relative; overflow: hidden; min-width: 0; --dk-shape: color-mix(in srgb, var(--text-3) 12%, transparent); --dk-sheen: color-mix(in srgb, var(--text) 5%, transparent); }
.dk::after {
  content: ""; position: absolute; inset: 0 -40%; pointer-events: none;
  background: linear-gradient(100deg, transparent 38%, var(--dk-sheen) 50%, transparent 62%);
  transform: translateX(-60%); animation: dk-sheen 1.6s ease-in-out infinite;
}
@keyframes dk-sheen { to { transform: translateX(60%); } }
/* The aria-hidden wrapper must not break each skeleton's own grid or flex layout. */
.dk > [aria-hidden] { display: contents; }
@media (prefers-reduced-motion: reduce) { .dk::after { display: none; } }
.dk-shape, .dk-line { display: block; background: var(--dk-shape); border-radius: 3px; }
.dk-line { height: 10px; }
.dk-svg { display: block; }
.dk-svg rect { fill: var(--dk-shape); }

/* Block graph: same scroll box and footer as .dg-bg */
.dk-bg { font-size: var(--fs-meta); line-height: 14px; }
.dk-bg-scroll { overflow-x: auto; overflow-y: hidden; scrollbar-width: thin; }
.dk-foot { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); margin-top: var(--space-2); height: 14px; }
.dk-foot .dk-line { width: 38%; max-width: 220px; }
.dk-legend { display: inline-flex; align-items: center; gap: var(--space-2xs); flex: none; }
.dk-legend i { display: block; width: 10px; height: 10px; border-radius: 2px; background: var(--dk-shape); }
.dk-legend .dk-line { width: 22px; margin: 0 var(--space-2xs); }

/* Bars: recharts frame of a 12px top margin, a y axis on the left and a 30px x axis */
.dk-bars { display: grid; grid-template-columns: 36px minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) 30px; padding-top: var(--space-3); box-sizing: border-box; }
.dk-bars-y { display: flex; flex-direction: column; justify-content: space-between; padding: 0 var(--space-2) 0 0; }
.dk-bars-y .dk-line { height: 8px; width: 22px; margin-left: auto; transform: translateY(-4px); }
.dk-bars-y .dk-line:last-child { transform: translateY(4px); }
.dk-bars-plot { display: grid; grid-template-columns: repeat(30, minmax(0, 1fr)); align-items: end; min-width: 0; padding-right: var(--space-1); border-bottom: 1px solid var(--dk-shape); }
.dk-bars-plot .dk-shape { width: 72%; justify-self: center; border-radius: 2px 2px 0 0; }
.dk-bars-x { grid-column: 2; display: flex; justify-content: space-between; padding: var(--space-2) var(--space-1) 0; }
.dk-bars-x .dk-line { height: 8px; width: 30px; }

/* Rows: the folder and model list grid, 24px per row like .dg-table */
.dk-rows { display: flex; flex-direction: column; }
.dk-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(48px, 88px) 52px 56px; gap: var(--space-10); align-items: center; height: 24px; min-width: 0; }
.dk-rows-two .dk-row { height: 45px; }
.dk-rows-two .dk-row .dk-line:first-child { box-shadow: 0 14px 0 -2px var(--dk-shape); }
.dk-row .dk-share { height: 4px; border-radius: 999px; background: var(--dk-shape); overflow: hidden; }
.dk-row .dk-share i { display: block; height: 100%; border-radius: 999px; background: color-mix(in srgb, var(--text-3) 22%, transparent); }
.dk-row .dk-n { margin-left: auto; width: 36px; }
.dk-row .dk-n:last-child { width: 44px; }
@container (max-width: 420px) { .dk-row { grid-template-columns: minmax(0, 1fr) 52px 56px; } .dk-row .dk-share { display: none; } }

/* Tile: a 32px figure line and a 16px context line, like .hm-num and .hm-context */
.dk-tile { display: flex; flex-direction: column; gap: 0; }
.dk-tile-num { height: 22px; width: 96px; margin: var(--space-half) 0; border-radius: 4px; }
.dk-tile-ctx { width: 140px; max-width: 80%; margin: var(--space-2xs) 0; }

/* Heatmap: same frame as .dm-heat */
.dk-heat { font-size: var(--fs-meta); line-height: 14px; overflow-x: auto; }
`;
