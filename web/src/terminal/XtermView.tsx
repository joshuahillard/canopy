import { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { urlRanges } from "./requests";
import { copyText } from "../qol/copyText";
import { isMac } from "../TitleBar";
import { trackSocket, untrackSocket } from "./sockets";

const cssVar = (name: string, fallback: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

const EXITED = 4001;
export default function XtermView({ id, active, cwd, command, run }: { id: string; active: boolean; cwd?: string; command?: string; run: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  const fitRef = useRef<() => void>(() => {});
  const termRef = useRef<Terminal | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    const el = host.current!;
    const term = new Terminal({
      fontFamily: '"JetBrains Mono", "Cascadia Mono", Consolas, monospace',
      fontSize: 13,
      cursorBlink: true,
      scrollback: 10000,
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
    if (activeRef.current) term.focus();
    term.write("\x1b[2mStarting shell...\x1b[0m");
    // Cmd+C on a Mac and Ctrl+C on Windows or Linux copy a selection; with none, Ctrl+C reaches the shell.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type === "keydown" && (e.key === "c" || e.key === "C") && (isMac() ? e.metaKey : e.ctrlKey) && term.hasSelection()) {
        void copyText(term.getSelection());
        return false;
      }
      return true;
    });
    term.registerLinkProvider({
      provideLinks(y, cb) {
        const text = term.buffer.active.getLine(y - 1)?.translateToString(true) ?? "";
        const links = urlRanges(text).map((r) => ({
          range: { start: { x: r.start + 1, y }, end: { x: r.end, y } },
          text: r.url,
          activate: () => { window.open(r.url, "_blank", "noopener,noreferrer"); },
        }));
        cb(links.length ? links : undefined);
      },
    });
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const q = new URLSearchParams({ id });
    if (cwd) q.set("cwd", cwd);
    const ws = new WebSocket(`${proto}://${location.host}/ws/terminal?${q}`);
    trackSocket(id, ws);
    const send = (m: unknown) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };
    const doFit = () => {
      if (!el.offsetWidth || !el.offsetHeight) return;
      try { fit.fit(); } catch { return; }
      send({ t: "r", cols: term.cols, rows: term.rows });
    };
    fitRef.current = doFit;
    let opened = false;
    let got = false;
    ws.onopen = () => {
      opened = true;
      doFit();
      if (command) send({ t: "i", d: command + (run ? "\r" : "") });
    };
    ws.onmessage = (e) => {
      if (typeof e.data !== "string") return;
      if (!got) { got = true; term.reset(); }
      term.write(e.data);
    };
    ws.onclose = (e) => {
      untrackSocket(id, ws);
      if (e.code === EXITED) return;
      term.write(opened ? "\r\n\x1b[2m[connection to the shell lost]\x1b[0m\r\n" : "\r\n\x1b[31mTerminal could not connect to the Canopy server.\x1b[0m\r\n");
    };
    const data = term.onData((d) => send({ t: "i", d }));
    const ro = new ResizeObserver(doFit);
    ro.observe(el);
    return () => {
      ro.disconnect();
      data.dispose();
      ws.onclose = null;
      untrackSocket(id, ws);
      ws.close();
      term.dispose();
      termRef.current = null;
    };
  }, [id, cwd]);

  useEffect(() => {
    if (!active) return;
    fitRef.current();
    termRef.current?.focus();
  }, [active]);

  return <div ref={host} className="term-view" data-active={active ? "1" : "0"} data-testid={active ? "terminal-view" : undefined} />;
}
