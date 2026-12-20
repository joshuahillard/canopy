// Scoped Home styles, rendered as a <style> tag: a CSS import would make esbuild overwrite dist/app.css.
export const homeCss = `
.hm-page { container-type: inline-size; }
.hm-dash-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--space-6) var(--space-5); align-items: stretch; }
.hm-dash-widget { min-width: 0; display: flex; flex-direction: column; }
.hm-dash-widget[data-size="1"] { grid-column: span 1; }
.hm-dash-widget[data-size="2"] { grid-column: span 2; }
.hm-dash-widget[data-size="3"] { grid-column: span 4; }
.hm-dash-widget > :last-child { flex: 1; }
.hm-dash-widget:is([data-widget="agentsWorking"], [data-widget="waitingOnYou"], [data-widget="agentOutcomes"]) { align-self: start; }
@container (max-width: 975px) {
  .hm-dash-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .hm-dash-widget[data-size="2"], .hm-dash-widget[data-size="3"] { grid-column: span 2; }
}
@container (max-width: 480px) {
  .hm-dash-grid { grid-template-columns: minmax(0, 1fr); }
  .hm-dash-widget { grid-column: span 1 !important; }
}

.hm-tile { border-radius: var(--radius-m); padding: var(--space-4) var(--space-4) var(--space-3); display: flex; flex-direction: column; gap: var(--space-2); min-height: 148px; height: 100%; min-width: 0; }
.hm-label { margin: 0; font-size: var(--fs-meta); line-height: 16px; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hm-num { font-size: var(--fs-num-xl); font-weight: var(--fw-medium); line-height: 48px; letter-spacing: -0.01em; color: var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hm-context { margin: 0; font-size: var(--fs-meta); line-height: 16px; color: var(--text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hm-tokenbar { display: flex; gap: var(--space-2xs); height: 4px; margin-top: var(--space-1); border-radius: 2px; overflow: hidden; }
.hm-tokenbar > div { min-width: 3px; }
.hm-legend { display: flex; flex-wrap: wrap; gap: var(--space-2xs) var(--space-10); font-size: var(--fs-meta); line-height: 14px; color: var(--text-3); margin: 0; }
.hm-legend span { display: inline-flex; align-items: center; gap: var(--space-half); white-space: nowrap; }
.hm-dot { width: 6px; height: 6px; border-radius: 999px; flex: none; display: inline-block; }

.hm-stats { display: flex; flex-wrap: wrap; gap: var(--space-1) var(--space-5); padding: var(--space-2xs) var(--space-2xs) 0; font-size: var(--fs-meta); line-height: 16px; color: var(--text-2); }
.hm-stats span { display: inline-flex; align-items: baseline; gap: var(--space-half); white-space: nowrap; }
.hm-stats b { font-weight: var(--fw-medium); color: var(--text); font-variant-numeric: tabular-nums; }

.hm-section { display: flex; flex-direction: column; min-width: 0; padding: var(--space-2xs) var(--space-4) var(--space-3); border-radius: var(--radius-m); }
.hm-section-head { display: flex; justify-content: space-between; align-items: baseline; gap: var(--space-3); padding: var(--space-14) 0 var(--space-3); }
.hm-section h2 { margin: 0; font-size: var(--fs-title); font-weight: var(--fw-medium); line-height: 18px; color: var(--text); }
.hm-section-meta { font-size: var(--fs-meta); color: var(--text-3); white-space: nowrap; }
.hm-empty { margin: 0; padding: var(--space-10) 0; font-size: var(--fs-body); color: var(--text-3); }

.hm-list { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
.hm-row { display: grid; grid-template-columns: 14px minmax(0, 1fr) auto; align-items: center; column-gap: var(--space-10); width: 100%; padding: var(--space-half) var(--space-half); margin: 0 calc(var(--space-half) * -1); border: 0; border-radius: var(--radius-s); background: transparent; color: inherit; text-align: left; text-decoration: none; font: inherit; cursor: pointer; }
.hm-row:hover { background: var(--hover); }
.hm-row:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: -2px; }
.hm-row-main { min-width: 0; display: flex; flex-direction: column; gap: var(--space-2xs); }
.hm-row-title { font-size: var(--fs-body); line-height: 18px; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hm-row-sub { font-size: var(--fs-meta); line-height: 16px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hm-row-r { font-size: var(--fs-meta); line-height: 16px; color: var(--text-3); white-space: nowrap; font-variant-numeric: tabular-nums; }
.hm-row-icon { color: var(--text-3); display: inline-flex; }
.hm-row-static { cursor: default; }
.hm-row-static:hover { background: transparent; }

.hm-dash-widget-editing { outline: 1px dashed var(--border); outline-offset: 4px; border-radius: var(--radius-m); }
.hm-dash-range-row { display: flex; justify-content: flex-end; margin-bottom: var(--space-2); }
.hm-dash-toolbar { display: flex; align-items: center; gap: var(--space-2); margin-bottom: var(--space-3); padding-bottom: var(--space-2); border-bottom: 1px dashed var(--border); }
.hm-dash-handle { cursor: grab; }
.hm-dash-handle:active { cursor: grabbing; }
.hm-dash-toolbar-mid { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-half); flex: 1; min-width: 0; }
.hm-dash-actions { display: flex; flex-wrap: wrap; gap: var(--space-2); align-items: center; }
`;
