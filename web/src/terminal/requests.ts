import { engineOf } from '../models.ts';

export const OPEN_TERMINAL = 'canopy:open-terminal';

/** Asks the built-in terminal for a shell in `cwd`. A `command` is typed into a fresh shell and runs when `run` is not false. */
export type TermRequest = { cwd?: string; command?: string; run?: boolean };
export type TermTab = { id: string; cwd?: string };

export const openTerminal = (req: TermRequest = {}) =>
  window.dispatchEvent(new CustomEvent<TermRequest>(OPEN_TERMINAL, { detail: req }));

/** Focus a tab already in the folder, or add one. A command always gets its own shell. */
export function routeRequest(tabs: TermTab[], active: string, req: TermRequest, fallbackCwd?: string):
  { focus: string } | { add: { cwd?: string; command?: string; run: boolean } } {
  const cwd = req.cwd || fallbackCwd;
  if (!req.command) {
    const hit = req.cwd ? tabs.find((t) => t.cwd === req.cwd) : tabs.find((t) => t.id === active) ?? tabs[0];
    if (hit) return { focus: hit.id };
  }
  return { add: { cwd, command: req.command, run: req.run !== false } };
}

/** A link a chat or tool emits that asks for a terminal: terminal:?cwd=/a&cmd=ls, or VS Code's new-terminal command. A command from a link is typed, never run. */
export function termLink(href: string): TermRequest | null {
  if (href === 'vscode://command/workbench.action.terminal.new') return {};
  const m = /^terminal:(?:\/{0,2}\?(.*))?$/.exec(href);
  if (!m) return null;
  const q = new URLSearchParams(m[1] ?? '');
  return { cwd: q.get('cwd') || undefined, command: q.get('cmd')?.replace(/[\r\n]/g, '') || undefined, run: false };
}

const URL_RE = /https?:\/\/[^\s<>"'`]*[^\s<>"'`.,;:!?)\]}]/g;

/** Web addresses in one line of terminal text, with 0-based start and exclusive end columns. */
export function urlRanges(text: string): { start: number; end: number; url: string }[] {
  return [...text.matchAll(URL_RE)].map((m) => ({ start: m.index, end: m.index + m[0].length, url: m[0] }));
}

/** The shell command that reopens a terminal chat where it left off. */
export const resumeCommand = (r: { id: string; model: string | null }) => {
  const engine = engineOf(r.model);
  return engine === 'codex' ? `codex resume ${r.id}` : engine === 'antigravity' ? `agy --conversation ${r.id}` : `claude --resume ${r.id}`;
};
