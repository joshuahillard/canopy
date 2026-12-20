export const dataSetCss = `
.ds-source { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-1) var(--space-2) 0; font-size: var(--fs-meta); color: var(--text-2); }
.ds-source .ds-menu { min-width: 0; max-width: 100%; flex: 1; justify-content: space-between; }
.nk-overlay.ds-dialog { display: flex; flex-direction: column; width: min(640px, 92vw); max-height: 76vh; }
.ds-head { display: flex; align-items: center; justify-content: space-between; gap: var(--space-3); padding: var(--space-3) var(--space-4); border-bottom: 1px solid var(--glass-edge); }
.ds-head h2 { margin: 0; font-size: var(--fs-title); font-weight: var(--fw-semibold); }
.ds-body { display: flex; flex-direction: column; gap: var(--space-3); padding: var(--space-4); overflow-y: auto; min-height: 0; }
.ds-note, .ds-empty { margin: 0; font-size: var(--fs-body); color: var(--text-2); }
.ds-error { margin: 0; font-size: var(--fs-meta); color: var(--waiting); }
.ds-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--space-2); }
.ds-list li { display: flex; align-items: center; gap: var(--space-2); padding: var(--space-2); border: 1px solid var(--glass-edge); border-radius: var(--radius-s); background: var(--glass-fill); }
.ds-item-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: calc(var(--space-1) / 2); font-size: var(--fs-body); }
.ds-item-text span { color: var(--text-2); font-size: var(--fs-meta); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ds-field { display: flex; flex-direction: column; gap: var(--space-1); font-size: var(--fs-meta); color: var(--text-2); flex: 1; min-width: 0; }
.ds-field input { height: var(--control-h-lg); padding: 0 var(--space-3); font-size: var(--fs-body); border: 1px solid var(--glass-edge); border-radius: var(--radius-s); background: var(--glass-fill); color: var(--text); }
.ds-field .ds-menu { width: 100%; justify-content: space-between; }
.ds-field .df-field { width: 100%; }
.ds-row { display: flex; gap: var(--space-3); }
.ds-filters { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--space-2); }
.ds-fieldset { margin: 0; padding: var(--space-2); min-width: 0; border: 1px solid var(--glass-edge); border-radius: var(--radius-s); }
.ds-fieldset legend { padding: 0 var(--space-1); font-size: var(--fs-meta); color: var(--text-2); }
.ds-checks { display: flex; flex-direction: column; gap: calc(var(--space-1) / 2); max-height: 120px; overflow-y: auto; }
.ds-check { display: flex; align-items: center; gap: var(--space-2); font-size: var(--fs-body); color: var(--text); min-width: 0; }
.ds-check span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ds-actions { display: flex; gap: var(--space-2); }
.ds-new { align-self: flex-start; }
@media (max-width: 560px) { .ds-filters { grid-template-columns: minmax(0, 1fr); } }
`;
