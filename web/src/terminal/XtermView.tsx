import { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";

const cssVar = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

export default function XtermView({ active, cwd }: { active: boolean; cwd?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const fitRef = useRef<() => void>(() => {});
  const termRef = useRef<Terminal | null>(null);

  useEffect(() => {
    const el = host.current!;
    const term = new Terminal({
      fontFamily: '"JetBrains Mono", "Cascadia Mono", Consolas, monospace',
      fontSize: 13,
      cursorBlink: true,
      theme: {
        background: cssVar("--bg", "#131714"),
        foreground: cssVar("--text", "#eaefeb"),
        cursor: cssVar("--accent-text", "#8cc4a4"),
        selectionBackground: cssVar("--hover", "#2a312b"),
      },
    });
    termRef.current = term;
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    term.write("\x1b[2mStarting shell...\x1b[0m");
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const q = cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
    const ws = new WebSocket(`${proto}://${location.host}/ws/terminal${q}`);
    const send = (m: unknown) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };
    const doFit = () => {
      if (!el.offsetWidth || !el.offsetHeight) return;
      try { fit.fit(); } catch { return; }
      send({ t: "r", cols: term.cols, rows: term.rows });
    };
    fitRef.current = doFit;
    let opened = false;
    ws.onopen = () => { opened = true; doFit(); };
    ws.onmessage = (e) => { if (typeof e.data === "string") term.write(e.data); };
    ws.onclose = () => term.write(opened ? "\r\n\x1b[2m[session ended]\x1b[0m\r\n" : "\r\n\x1b[31mTerminal could not connect to the Canopy server.\x1b[0m\r\n");
    const data = term.onData((d) => send({ t: "i", d }));
    const ro = new ResizeObserver(doFit);
    ro.observe(el);
    return () => {
      ro.disconnect();
      data.dispose();
      ws.onclose = null;
      ws.close();
      term.dispose();
      termRef.current = null;
    };
  }, [cwd]);

  useEffect(() => {
    if (!active) return;
    fitRef.current();
    termRef.current?.focus();
  }, [active]);

  return <div ref={host} className="term-view" data-active={active ? "1" : "0"} data-testid={active ? "terminal-view" : undefined} />;
}
