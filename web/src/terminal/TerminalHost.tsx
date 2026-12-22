import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { OPEN_TERMINAL, routeRequest } from "./requests";
import { newId } from "../board/api";
import { killTerminal } from "./sockets";
import type { TermRequest, TermTab } from "./requests";

const XtermView = lazy(() => import("./XtermView"));

type Dock = "bottom" | "top" | "left" | "right";
const DOCKS: Dock[] = ["bottom", "left", "right", "top"];
const KEY = "canopy.term.v1";
const TABS = "canopy.term.tabs.v1";
const MIN = 120;

/** A command runs once, in the tab it was asked for, so only the folder survives a reload. */
type Tab = TermTab & { command?: string; run?: boolean };
function loadTabs(): { tabs: Tab[]; active: string } {
  try {
    const v = JSON.parse(localStorage.getItem(TABS) || "");
    const tabs = (v.tabs as Tab[]).filter((t) => typeof t.id === "string").map((t) => ({ id: t.id, cwd: typeof t.cwd === "string" ? t.cwd : undefined }));
    if (tabs.length) return { tabs, active: tabs.some((t) => t.id === v.active) ? v.active : tabs[0].id };
  } catch { /* none saved */ }
  return { tabs: [], active: "" };
}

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

export function TerminalHost(p: { open: boolean; onOpen: () => void; onClose: () => void; cwd?: string; children: React.ReactNode }) {
  const [saved, setLayout] = useState(load);
  const { dock } = saved;
  const [{ tabs: first, active: firstActive }] = useState(loadTabs);
  const [tabs, setTabs] = useState<Tab[]>(first);
  const [active, setActive] = useState(firstActive);
  const [drag, setDrag] = useState(false);
  const grid = useRef<HTMLDivElement>(null);
  const vertical = dock === "left" || dock === "right";
  const size = vertical ? saved.w : saved.h;

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(saved)); }, [saved]);
  useEffect(() => { localStorage.setItem(TABS, JSON.stringify({ tabs: tabs.map(({ id, cwd }) => ({ id, cwd })), active })); }, [tabs, active]);

  const add = useCallback((t: Omit<Tab, "id"> = { cwd: p.cwd }) => {
    const id = newId();
    setTabs((all) => [...all, { id, ...t }]);
    setActive(id);
  }, [p.cwd]);

  // A request to open a terminal from anywhere in the app: show the panel, then focus or add the tab.
  const now = useRef({ tabs, active, cwd: p.cwd, onOpen: p.onOpen, add });
  now.current = { tabs, active, cwd: p.cwd, onOpen: p.onOpen, add };
  useEffect(() => {
    const on = (e: Event) => {
      const n = now.current;
      const r = routeRequest(n.tabs, n.active, (e as CustomEvent<TermRequest>).detail ?? {}, n.cwd);
      if ("focus" in r) setActive(r.focus); else n.add(r.add);
      n.onOpen();
    };
    window.addEventListener(OPEN_TERMINAL, on);
    return () => window.removeEventListener(OPEN_TERMINAL, on);
  }, []);

  useEffect(() => { if (p.open && tabs.length === 0) add(); }, [p.open, tabs.length, add]);

  const close = (id: string) => {
    killTerminal(id);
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
            <button className="term-btn" data-testid="terminal-add" aria-label="New terminal" onClick={() => add()}>+</button>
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
              {tabs.map(({ id, cwd, command, run }) => <XtermView key={id} id={id} active={p.open && id === active} cwd={cwd} command={command} run={run !== false} />)}
            </Suspense>
          </div>
        </section>
      )}
    </div>
  );
}
