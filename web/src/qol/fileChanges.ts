/** Collect the file edits a chat made from its saved tool events, and diff them line by line. */

/** known=false: the text before the edit was not saved, so the edit shows as plain text and stays out of the totals.
 *  confirmed=false: no completion event arrived, so the edit may never have run and stays out of the totals. */
export interface FileEdit { id: string; ts: string; tool: string; agentId?: string; agentType?: string; old: string; new: string; truncated: boolean; failed: boolean; known: boolean; confirmed: boolean }
/** counted is false when no edit to the file had a known before and after, so its totals mean nothing. */
export interface FileChange { path: string; edits: FileEdit[]; last: string; added: number; removed: number; created: boolean; counted: boolean }
export type DiffLine = { type: 'same' | 'add' | 'del' | 'gap'; text: string };

type Ev = { ts: string; event?: string; hook_event_name?: string; tool_name?: string; tool_use_id?: string; tool_input?: unknown; tool_response?: unknown; agent_id?: string; agent_type?: string };

const EDIT_TOOLS = /^(Edit|Write|MultiEdit|NotebookEdit)$/;

/** Read a string field from JSON text that may be cut off part way. */
function partialField(text: string, name: string): string | null {
  const m = new RegExp(`"${name}":"((?:[^"\\\\]|\\\\.)*)("|\\\\?$)`).exec(text);
  if (!m) return null;
  try { return JSON.parse(`"${m[1]}"`); } catch { return m[1]; }
}

/** The server clips long tool JSON two ways: older logs keep { _truncated, text } with the JSON cut part way,
 *  newer ones keep every key and cut only the long strings. */
function inputOf(raw: unknown): { input: Record<string, unknown>; truncated: boolean; text?: string } {
  const r = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  if (!r._truncated) return { input: r, truncated: false };
  if (Object.keys(r).length === 2 && typeof r.text === 'string') {
    try { return { input: JSON.parse(r.text), truncated: false }; } catch { return { input: {}, truncated: true, text: r.text }; }
  }
  const { _truncated, ...input } = r;
  return { input, truncated: true };
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
export const normPath = (p: string) => p.replace(/\\/g, '/');

const toolPhase = (ev: Ev) => ev.event ?? ev.hook_event_name ?? '';

/** One entry per tool call: a later PostToolUse replaces its PreToolUse, a failure marks it failed. */
export function collectChanges(events: Ev[]): FileChange[] {
  const calls = new Map<string, { ev: Ev; failed: boolean; done: boolean }>();
  for (const ev of events) {
    const phase = toolPhase(ev);
    if (!ev.tool_name || !EDIT_TOOLS.test(ev.tool_name) || !/^(PreToolUse|PostToolUse|PostToolUseFailure)$/.test(phase)) continue;
    const id = ev.tool_use_id || `${ev.ts}:${ev.tool_name}`;
    const prior = calls.get(id);
    let stored = ev;
    if (prior) {
      if (phase === 'PreToolUse') stored = prior.ev;
      else if (phase === 'PostToolUse' || phase === 'PostToolUseFailure') {
        stored = {
          ...ev,
          tool_name: ev.tool_name ?? prior.ev.tool_name,
          tool_input: ev.tool_input ?? prior.ev.tool_input,
          tool_response: ev.tool_response ?? prior.ev.tool_response,
        };
      }
    }
    calls.set(id, { ev: stored, failed: phase === 'PostToolUseFailure' || !!prior?.failed, done: phase === 'PostToolUse' || !!prior?.done });
  }
  const files = new Map<string, FileChange>();
  for (const [id, { ev, failed, done }] of calls) {
    const { input, truncated, text } = inputOf(ev.tool_input);
    // Only a cut-off JSON text can still show a field came through whole; a clipped object may hold cut strings.
    const has = (n: string) => !!text && partialField(text, n) !== null;
    const field = (n: string) => str(input[n]) || (text ? partialField(text, n) ?? '' : '');
    // Write reports create or update; an update's earlier text is saved only when it fit under the cap.
    const response = inputOf(ev.tool_response);
    const kind = str(response.input.type) || (response.text ? partialField(response.text, 'type') ?? '' : '');
    const original = !response.truncated && typeof response.input.originalFile === 'string' ? response.input.originalFile : null;
    const path = field('file_path') || field('notebook_path') || field('path');
    if (!path) continue;
    const base = { id, ts: ev.ts, tool: ev.tool_name!, agentId: ev.agent_id, agentType: ev.agent_type, truncated, failed, confirmed: done };
    const write = ev.tool_name === 'Write';
    const edits: FileEdit[] = ev.tool_name === 'MultiEdit' && Array.isArray(input.edits)
      ? (input.edits as Record<string, unknown>[]).map((e, i) => ({ ...base, id: `${id}:${i}`, old: str(e.old_string), new: str(e.new_string), known: !truncated }))
      : write
        ? [{ ...base, old: original ?? '', new: field('content'), known: !truncated && (kind === 'create' || original !== null) }]
        : ev.tool_name === 'NotebookEdit'
          // A notebook edit carries only the new cell text; the old cell is known only for an insert, where it was empty.
          ? [{ ...base, old: '', new: field('new_source'), known: !truncated && field('edit_mode') === 'insert' }]
          : [{ ...base, old: field('old_string'), new: field('new_string'), known: !truncated || (has('old_string') && has('new_string')) }];
    const key = normPath(path);
    const file = files.get(key) ?? { path: key, edits: [], last: '', added: 0, removed: 0, created: false, counted: false };
    for (const e of edits) {
      file.edits.push(e);
      if (!failed && done && e.known) {
        file.counted = true;
        const d = lineDiff(e.old, e.new);
        file.added += d.filter((l) => l.type === 'add').length;
        file.removed += d.filter((l) => l.type === 'del').length;
      }
    }
    if (write && kind === 'create' && file.edits.length === edits.length) file.created = true;
    if (ev.ts > file.last) file.last = ev.ts;
    files.set(key, file);
  }
  for (const f of files.values()) f.edits.sort((a, b) => a.ts.localeCompare(b.ts));
  return [...files.values()].sort((a, b) => b.last.localeCompare(a.last));
}

const MAX_LINES = 600;

/** Line diff by longest common subsequence, with unchanged runs folded to three lines of context. */
export function lineDiff(a: string, b: string, context = 3): DiffLine[] {
  const x = a ? a.split('\n') : [];
  const y = b ? b.split('\n') : [];
  let raw: DiffLine[];
  if (x.length > MAX_LINES || y.length > MAX_LINES) {
    raw = [...x.map((text) => ({ type: 'del' as const, text })), ...y.map((text) => ({ type: 'add' as const, text }))];
  } else {
    const n = x.length, m = y.length;
    const lcs = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = x[i] === y[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    raw = [];
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && x[i] === y[j]) { raw.push({ type: 'same', text: x[i] }); i++; j++; }
      else if (i < n && (j === m || lcs[i + 1][j] >= lcs[i][j + 1])) raw.push({ type: 'del', text: x[i++] });
      else raw.push({ type: 'add', text: y[j++] });
    }
  }
  const keep = raw.map((l, k) => l.type !== 'same' || raw.slice(Math.max(0, k - context), k + context + 1).some((o) => o.type !== 'same'));
  const out: DiffLine[] = [];
  raw.forEach((l, k) => {
    if (keep[k]) out.push(l);
    else if (keep[k - 1] !== false || k === 0) out.push({ type: 'gap', text: '' });
  });
  return out;
}

/** An editor link that opens the file in VS Code on this machine. */
export const editorUrl = (path: string) => `vscode://file/${encodeURI(normPath(path)).replace(/[#?]/g, (c) => (c === '#' ? '%23' : '%3F'))}`;

const FILE_EDIT_TOOLS = EDIT_TOOLS;

const trailHasEdits = (trail: { kind: string; tool_name?: string }[]) =>
  trail.some((t) => t.kind === 'tool' && t.tool_name && FILE_EDIT_TOOLS.test(t.tool_name));

/** File-editing tools seen in live hook trails, including workers. */
export function sessionHasFileEdits(session: {
  trail: { kind: string; tool_name?: string }[];
  trail_summary?: { edits: number };
  subagents: Record<string, { trail: { kind: string; tool_name?: string }[]; trail_summary?: { edits: number } }>;
}): boolean {
  if (trailHasEdits(session.trail) || (session.trail_summary?.edits ?? 0) > 0) return true;
  return Object.values(session.subagents).some((w) => trailHasEdits(w.trail) || (w.trail_summary?.edits ?? 0) > 0);
}
