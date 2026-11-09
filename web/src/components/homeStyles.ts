// Scoped Home styles, rendered as a <style> tag: a CSS import would make esbuild overwrite dist/app.css.
export const homeCss = `
.hm-page { container-type: inline-size; }
.hm-dash-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: var(--space-6) var(--space-5); align-items: stretch; }
.hm-dash-widget { min-width: 0; display: flex; flex-direction: column; }
.hm-dash-widget[data-size="1"] { grid-column: span 1; }
.hm-dash-widget[data-size="2"] { grid-column: span 2; }
.hm-dash-widget[data-size="3"] { grid-column: span 4; }
.hm-dash-widget > :last-child { flex: 1; }
@container (max-width: 975px) {
  .hm-dash-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .hm-dash-widget[data-size="2"], .hm-dash-widget[data-size="3"] { grid-column: span 2; }
}
@container (max-width: 480px) {
  .hm-dash-grid { grid-template-columns: minmax(0, 1fr); }
  .hm-dash-widget { grid-column: span 1 !important; }
}

.hm-tile { border-radius: var(--radius-m); padding: 16px 16px 12px; display: flex; flex-direction: column; gap: 8px; min-height: 148px; height: 100%; min-width: 0; }
.hm-label { margin: 0; font-size: 12px; line-height: 16px; color: var(--text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hm-num { font-size: 44px; font-weight: var(--fw-medium); line-height: 48px; letter-spacing: -0.01em; color: var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hm-context { margin: 0; font-size: 12px; line-height: 16px; color: var(--text-2); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hm-tokenbar { display: flex; gap: 2px; height: 4px; margin-top: 4px; border-radius: 2px; overflow: hidden; }
.hm-tokenbar > div { min-width: 3px; }
.hm-legend { display: flex; flex-wrap: wrap; gap: 2px 10px; font-size: 12px; line-height: 14px; color: var(--text-3); margin: 0; }
.hm-legend span { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
.hm-dot { width: 6px; height: 6px; border-radius: 999px; flex: none; display: inline-block; }

.hm-stats { display: flex; flex-wrap: wrap; gap: 4px 20px; padding: 2px 2px 0; font-size: 12px; line-height: 16px; color: var(--text-2); }
.hm-stats span { display: inline-flex; align-items: baseline; gap: 5px; white-space: nowrap; }
.hm-stats b { font-weight: var(--fw-medium); color: var(--text); font-variant-numeric: tabular-nums; }

.hm-section { display: flex; flex-direction: column; min-width: 0; padding: 2px 16px 12px; border-radius: var(--radius-m); }
.hm-section-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding: 14px 0 12px; }
.hm-section h2 { margin: 0; font-size: 14px; font-weight: var(--fw-medium); line-height: 18px; color: var(--text); }
.hm-section-meta { font-size: 12px; color: var(--text-3); white-space: nowrap; }
.hm-empty { margin: 0; padding: 10px 0; font-size: 13px; color: var(--text-3); }

.hm-list { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
.hm-row { display: grid; grid-template-columns: 14px minmax(0, 1fr) auto; align-items: center; column-gap: 10px; width: 100%; padding: 7px 6px; margin: 0 -6px; border: 0; border-radius: var(--radius-s); background: transparent; color: inherit; text-align: left; text-decoration: none; font: inherit; cursor: pointer; }
.hm-row:hover { background: var(--hover); }
.hm-row:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: -2px; }
.hm-row-main { min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.hm-row-title { font-size: 13px; line-height: 18px; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hm-row-sub { font-size: 12px; line-height: 16px; color: var(--text-3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hm-row-r { font-size: 12px; line-height: 16px; color: var(--text-3); white-space: nowrap; font-variant-numeric: tabular-nums; }
.hm-row-icon { color: var(--text-3); display: inline-flex; }
.hm-row-static { cursor: default; }
.hm-row-static:hover { background: transparent; }

.hm-dash-widget-editing { outline: 1px dashed var(--border); outline-offset: 4px; border-radius: var(--radius-m); }
.hm-dash-range-row { display: flex; justify-content: flex-end; margin-bottom: var(--space-2); }
.hm-dash-toolbar { display: flex; align-items: center; gap: 8px; margin-bottom: var(--space-3); padding-bottom: var(--space-2); border-bottom: 1px dashed var(--border); }
.hm-dash-handle { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border: 1px solid var(--border); border-radius: var(--radius-s); background: var(--raised); color: var(--text-2); cursor: grab; }
.hm-dash-handle:active { cursor: grabbing; }
.hm-dash-handle:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: 2px; }
.hm-dash-toolbar-mid { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; flex: 1; min-width: 0; }
.hm-dash-pill { min-width: 28px; height: 28px; padding: 0 8px; font-size: 12px; font-weight: var(--fw-semibold); border: 1px solid var(--border); border-radius: var(--radius-s); background: var(--surface); color: var(--text-2); }
.hm-dash-pill.is-on { background: var(--accent-fill); color: var(--on-accent); border-color: transparent; }
.hm-dash-range { height: var(--control-h-lg); font-size: 12px; border: 1px solid var(--border-strong); border-radius: var(--radius-s); background: var(--surface); color: var(--text); padding: 0 8px; }
.hm-dash-remove { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border: 1px solid var(--border); border-radius: var(--radius-s); background: var(--surface); color: var(--text-2); }
.hm-dash-tray { margin-top: var(--space-4); padding: var(--space-3); border: 1px dashed var(--border); border-radius: var(--radius-m); background: var(--surface); }
.hm-dash-tray-title { margin: 0 0 var(--space-2); font-size: 13px; font-weight: var(--fw-semibold); color: var(--text); }
.hm-dash-tray-list { display: flex; flex-wrap: wrap; gap: 8px; }
.hm-dash-tray-btn { font-size: 12px; padding: 6px 10px; border-radius: var(--radius-s); border: 1px solid var(--border); background: var(--raised); color: var(--text); }
.hm-dash-tray-btn:hover { background: var(--hover); }
.hm-dash-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.hm-dash-actions button { font-size: 13px; padding: 8px 12px; border-radius: var(--radius-s); border: 1px solid var(--border); background: var(--raised); color: var(--text); white-space: nowrap; }
.hm-dash-actions button:hover { background: var(--hover); }
.hm-dash-actions .hm-dash-primary { background: var(--accent-fill); color: var(--on-accent); border-color: transparent; }
`;
