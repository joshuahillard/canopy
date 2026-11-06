import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";

const XtermView = lazy(() => import("./XtermView"));

type Dock = "bottom" | "top" | "left" | "right";
const DOCKS: Dock[] = ["bottom", "left", "right", "top"];
const KEY = "canopy.term.v1";
const MIN = 120;

/** Height for top and bottom docks, width for left and right, so a side dock keeps room for its tabs. */
type Saved = { dock: Dock; h: number; w: number };
function load(): Saved {
  const base: Saved = { dock: "bottom", h: 280, w: 520 };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "");
    if (DOCKS.includes(v.dock)) return { dock: v.dock, h: Number.isFinite(v.h) ? v.h : base.h, w: Number.isFinite(v.w) ? v.w : base.w };
  } catch { /* defaults */ }
  return base;
}

export function TerminalHost(p: { open: boolean; onClose: () => void; cwd?: string; children: React.ReactNode }) {
  const [saved, setLayout] = useState(load);
  const { dock } = saved;
  const [tabs, setTabs] = useState<{ id: number; cwd?: string }[]>([]);
  const [active, setActive] = useState(0);
  const [drag, setDrag] = useState(false);
  const next = useRef(1);
  const grid = useRef<HTMLDivElement>(null);
  const vertical = dock === "left" || dock === "right";
  const size = vertical ? saved.w : saved.h;

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(saved)); }, [saved]);

  const add = useCallback(() => {
    const id = next.current++;
    setTabs((t) => [...t, { id, cwd: p.cwd }]);
    setActive(id);
  }, [p.cwd]);

  useEffect(() => { if (p.open && tabs.length === 0) add(); }, [p.open, tabs.length, add]);

  const close = (id: number) => {
    const rest = tabs.filter((t) => t.id !== id);
    setTabs(rest);
    if (rest.length === 0) p.onClose();
    else if (active === id) setActive(rest[Math.max(0, tabs.findIndex((t) => t.id === id) - 1)].id);
  };

  const max = () => {
    const r = grid.current?.getBoundingClientRect();
    return Math.max(MIN, (r ? (vertical ? r.width : r.height) : 800) - 160);
  };
  const setSize = (n: number) => setLayout((l) => ({ ...l, [vertical ? "w" : "h"]: Math.round(Math.min(max(), Math.max(MIN, n))) }));

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return;
    const r = grid.current!.getBoundingClientRect();
    setSize(dock === "bottom" ? r.bottom - e.clientY : dock === "top" ? e.clientY - r.top
      : dock === "right" ? r.right - e.clientX : e.clientX - r.left);
  };
  const onKey = (e: React.KeyboardEvent) => {
    const grow = vertical ? (dock === "left" ? "ArrowRight" : "ArrowLeft") : (dock === "top" ? "ArrowDown" : "ArrowUp");
    const shrink = vertical ? (dock === "left" ? "ArrowLeft" : "ArrowRight") : (dock === "top" ? "ArrowUp" : "ArrowDown");
    if (e.key === grow) { e.preventDefault(); setSize(size + 24); }
    else if (e.key === shrink) { e.preventDefault(); setSize(size - 24); }
  };

  const labels: Record<Dock, string> = { bottom: "Bottom", left: "Left", right: "Right", top: "Top" };
  const style = { "--term-size": `${size}px` } as React.CSSProperties;
  return (
    <div ref={grid} className="term-grid" data-dock={dock} style={style}>
      <div className="term-main">{p.children}</div>
      {(p.open || tabs.length > 0) && (
        <section className="term-panel" data-testid="terminal-panel" data-dock={dock} aria-label="Terminal" hidden={!p.open}>
          <div
            className="term-split" role="separator" tabIndex={0}
            aria-orientation={vertical ? "vertical" : "horizontal"} aria-label="Resize terminal"
            aria-valuenow={size} aria-valuemin={MIN} aria-valuemax={max()}
            data-drag={drag ? "1" : "0"}
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDrag(true); }}
            onPointerMove={onPointerMove}
            onPointerUp={() => setDrag(false)} onPointerCancel={() => setDrag(false)}
            onKeyDown={onKey}
          />
          <div className="term-head">
            <div className="term-tabs" role="tablist" aria-label="Terminals">
              {tabs.map(({ id, cwd }, i) => (
                <div key={id} className="term-tab">
                  <button
                    role="tab" className="term-tab-label" data-testid="terminal-tab"
                    aria-selected={id === active} title={cwd ?? `Terminal ${i + 1}`} onClick={() => setActive(id)}
                  >Terminal {i + 1}</button>
                  <button
                    className="term-btn" data-testid="terminal-close"
                    aria-label={`Close terminal ${i + 1}`} onClick={() => close(id)}
                  >x</button>
                </div>
              ))}
            </div>
            <button className="term-btn" data-testid="terminal-add" aria-label="New terminal" onClick={add}>+</button>
            <div className="term-docks">
              {DOCKS.map((d) => (
                <button
                  key={d} className="term-btn" data-testid="terminal-dock"
                  aria-label={`Dock ${d}`} aria-pressed={dock === d}
                  onClick={() => setLayout((l) => ({ ...l, dock: d }))}
                >{labels[d]}</button>
              ))}
            </div>
            <button className="term-btn" aria-label="Close terminal panel" onClick={p.onClose}>Hide</button>
          </div>
          <div className="term-body">
            <Suspense fallback={<div className="term-loading">Loading terminal</div>}>
              {tabs.map(({ id, cwd }) => <XtermView key={id} active={p.open && id === active} cwd={cwd} />)}
            </Suspense>
          </div>
        </section>
      )}
    </div>
  );
}
