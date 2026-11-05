export const dataSetCss = `
.ds-source { display: flex; align-items: center; gap: 8px; padding: 4px 8px 0; font-size: 12px; color: var(--text-2); }
.ds-source select { height: 28px; min-width: 0; max-width: 100%; flex: 1; padding: 0 8px; font-size: 12px; border: 1px solid var(--border); border-radius: var(--radius-s); background: var(--surface); color: var(--text); }
.ds-dialog { position: fixed; inset: 0; margin: auto; width: min(640px, 92vw); max-width: 92vw; max-height: 88vh; overflow: auto; padding: 0; border: 1px solid var(--border); border-radius: var(--radius-m); background: var(--raised); color: var(--text); }
.ds-dialog::backdrop { background: rgba(0, 0, 0, 0.45); }
.ds-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 18px; border-bottom: 1px solid var(--border); }
.ds-head h2 { margin: 0; font-size: 15px; font-weight: var(--fw-semibold); }
.ds-body { display: flex; flex-direction: column; gap: 12px; padding: 16px 18px 18px; overflow-y: auto; max-height: calc(100vh - 140px); }
.ds-note, .ds-empty { margin: 0; font-size: 13px; color: var(--text-2); }
.ds-error { margin: 0; font-size: 12px; color: var(--waiting); }
.ds-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.ds-list li { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border: 1px solid var(--border); border-radius: var(--radius-s); background: var(--surface); }
.ds-item-text { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; font-size: 13px; }
.ds-item-text span { color: var(--text-2); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ds-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--text-2); flex: 1; }
.ds-field input, .ds-field select { height: 34px; padding: 0 10px; font-size: 13px; border: 1px solid var(--border); border-radius: var(--radius-s); background: var(--surface); color: var(--text); }
.ds-row { display: flex; gap: 12px; }
.ds-filters { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.ds-fieldset { margin: 0; padding: 8px 10px; min-width: 0; border: 1px solid var(--border); border-radius: var(--radius-s); }
.ds-fieldset legend { padding: 0 4px; font-size: 12px; color: var(--text-2); }
.ds-checks { display: flex; flex-direction: column; gap: 2px; max-height: 120px; overflow-y: auto; }
.ds-checks label, .ds-check { display: flex; align-items: center; gap: 6px; font-size: 13px; color: var(--text); min-width: 0; }
.ds-checks label span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ds-actions { display: flex; gap: 8px; }
.ds-btn { min-height: 32px; padding: 0 12px; font-size: 13px; border: 1px solid var(--border); border-radius: var(--radius-s); background: none; color: var(--text); cursor: pointer; }
.ds-btn:hover { background: var(--hover); }
.ds-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.ds-primary { align-self: flex-start; background: var(--accent-text); color: var(--surface); border-color: transparent; }
.ds-primary:hover { background: var(--accent-text); filter: brightness(1.1); }
.ds-dialog :focus-visible { outline: var(--focus-ring-width, 2px) solid var(--focus-ring); outline-offset: 2px; }
@media (max-width: 560px) { .ds-filters { grid-template-columns: minmax(0, 1fr); } }
`;
