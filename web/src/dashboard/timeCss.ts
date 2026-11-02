// Styles for the productivity and time-by-project widgets in ./TimeWidgets.tsx.
export const timeCss = `
.pr-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
.pr-card { position: relative; display: flex; flex-direction: column; gap: 6px; min-width: 0; padding: 12px 14px; border: 1px solid var(--border); border-radius: var(--radius-m); background: var(--raised); transition: border-color .2s, transform .2s, background .2s; }
.pr-card:hover { border-color: color-mix(in srgb, var(--accent-fill) 55%, var(--border)); transform: translateY(-1px); }
.pr-card[data-stat="time"] { background: color-mix(in srgb, var(--accent-fill) 14%, var(--raised)); border-color: color-mix(in srgb, var(--accent-fill) 45%, var(--border)); }
.pr-card .hm-label { white-space: nowrap; }
.pr-num { font-size: 34px; line-height: 38px; font-weight: 600; letter-spacing: -0.01em; color: var(--accent-text); font-variant-numeric: tabular-nums; white-space: nowrap; }
.pr-top { display: flex; align-items: center; gap: 8px; min-height: 38px; font-size: 22px; line-height: 28px; font-weight: 600; color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pr-top .tp-dot { width: 12px; height: 12px; border-radius: 3px; }
.pr-trend { display: inline-flex; gap: 5px; align-items: baseline; font-size: 12px; line-height: 16px; color: var(--text-2); }
.pr-trend[data-dir="up"] { color: var(--accent-text); }
.pr-trend[data-dir="down"] { color: var(--waiting); }
.pr-bars { display: flex; align-items: flex-end; gap: 2px; height: 40px; margin-top: 4px; }
.pr-bar { flex: 1 1 0; min-width: 2px; height: 100%; display: flex; align-items: flex-end; border-radius: 2px 2px 0 0; background: color-mix(in srgb, var(--text-3) 12%, transparent); }
.pr-bar i { display: block; width: 100%; border-radius: 2px 2px 0 0; background: color-mix(in srgb, var(--accent-fill) 70%, transparent); transition: height .7s cubic-bezier(.22,1,.36,1), background .2s; }
.pr-bar:hover i, .pr-bar[data-last] i { background: var(--accent-text); }
/* Cost and token tiles sit below the productivity block, so they stay small. */
.hm-dash-widget[data-widget="costToday"] .hm-tile, .hm-dash-widget[data-widget="tokensToday"] .hm-tile { min-height: 0; gap: 4px; padding: 12px 0 8px; }
.hm-dash-widget[data-widget="costToday"] .hm-num, .hm-dash-widget[data-widget="tokensToday"] .hm-num { font-size: 26px; line-height: 30px; }
.hm-dash-widget[data-widget="costToday"] .dg-spark { height: 24px; }
@container (max-width: 975px) { .pr-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@container (max-width: 480px) { .pr-grid { grid-template-columns: minmax(0, 1fr); } }

.tp-total { font-size: 13px; font-weight: 600; color: var(--accent-text); }
.tp { display: flex; flex-direction: column; gap: 14px; }
.tp-stack { display: flex; height: 14px; gap: 2px; border-radius: 7px; overflow: hidden; }
.tp-seg { flex-basis: 0; min-width: 3px; transition: flex-grow .8s cubic-bezier(.22,1,.36,1), opacity .2s; }
.tp-seg[data-dim] { opacity: .3; }
.tp-cols { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: 28px; }
.tp-sub { margin: 0 0 6px; font-size: 12px; font-weight: 500; color: var(--text-3); }
.tp-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.tp-item { position: relative; }
.tp-row { display: grid; grid-template-columns: minmax(90px, 160px) minmax(40px, 1fr) 72px 36px; gap: 10px; align-items: center; width: calc(100% + 12px); min-height: 32px; padding: 4px 6px; margin: 0 -6px; border: 0; border-radius: var(--radius-s); background: transparent; color: var(--text); font-size: 13px; text-align: left; transition: background .15s; }
button.tp-row { cursor: pointer; }
.tp-item:hover .tp-row, .tp-item[data-hot] .tp-row { background: var(--hover); }
.tp-row:focus-visible { outline: var(--focus-ring-width) solid var(--focus-ring); outline-offset: -2px; }
.tp-name { display: inline-flex; align-items: center; gap: 8px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tp-dot { width: 8px; height: 8px; border-radius: 2px; flex: none; }
.tp-track { height: 8px; border-radius: 4px; background: color-mix(in srgb, var(--text-3) 14%, transparent); overflow: hidden; }
.tp-fill { display: block; height: 100%; border-radius: 4px; transition: width .8s cubic-bezier(.22,1,.36,1); }
.tp-time { text-align: right; color: var(--text); font-weight: 500; white-space: nowrap; }
.tp-pct { text-align: right; color: var(--text-2); font-size: 12px; }
.tp-pop { position: absolute; z-index: 30; left: 120px; top: calc(100% - 4px); display: none; flex-direction: column; gap: 2px; min-width: 190px; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border-strong); background: var(--raised); box-shadow: var(--overlay-shadow); color: var(--text-2); font-size: 12px; line-height: 16px; pointer-events: none; }
.tp-pop b { color: var(--text); font-weight: 500; }
.tp-pop-hint { color: var(--accent-text); }
.tp-item:hover .tp-pop, .tp-item:focus-within .tp-pop { display: flex; }
@container (max-width: 975px) { .tp-cols { grid-template-columns: minmax(0, 1fr); gap: 16px; } }
@container (max-width: 480px) { .tp-row { grid-template-columns: minmax(70px, 1fr) 64px 32px; } .tp-track { display: none; } }
@media (prefers-reduced-motion: reduce) {
  .pr-card, .pr-bar i, .tp-seg, .tp-fill, .tp-row { transition: none; }
  .pr-card:hover { transform: none; }
}
`;
