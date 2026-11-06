import { collectChanges, lineDiff, type FileChange } from '../qol/fileChanges.ts';

export interface SynopsisFile { path: string; added: number; removed: number; markdown: string; long: boolean; unknown: boolean }
type Ev = { event?: string; tool_name?: string; tool_response?: unknown; agent_id?: string; last_assistant_message?: string };

const LONG_LINES = 30;

export function synopsisFiles(changes: FileChange[]): SynopsisFile[] {
  const out: SynopsisFile[] = [];
  for (const file of changes) {
    const lines: string[] = [];
    let unknown = false;
    for (const e of file.edits) {
      if (e.failed) continue;
      if (!e.known) { unknown = true; lines.push('# before text not saved', ...(e.new ? e.new.split('\n') : []).map((t) => `+${t}`)); continue; }
      for (const l of lineDiff(e.old, e.new)) lines.push(l.type === 'gap' ? '…' : `${l.type === 'add' ? '+' : l.type === 'del' ? '-' : ' '}${l.text}`);
    }
    if (!lines.length) continue;
    // Longer than any backtick run in the diff, so a ``` line in the file cannot close the block.
    const fence = '`'.repeat(Math.max(3, ...lines.flatMap((l) => (l.match(/`+/g) ?? []).map((r) => r.length + 1))));
    out.push({ path: file.path, added: file.added, removed: file.removed, markdown: `${fence}diff\n${lines.join('\n')}\n${fence}`, long: lines.length > LONG_LINES, unknown });
  }
  return out;
}

function textOf(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (!raw || typeof raw !== 'object') return '';
  const r = raw as { content?: unknown; text?: unknown };
  if (Array.isArray(r.content)) return r.content.map((c) => (c && typeof (c as { text?: unknown }).text === 'string' ? (c as { text: string }).text : '')).filter(Boolean).join('\n');
  return typeof r.text === 'string' ? r.text : '';
}

/** The worker final report: the dispatch result that names this agent, else its SubagentStop message, else the fallback. */
export function agentReport(events: Ev[], agentId: string, fallback: string | null): string | null {
  for (const ev of events) {
    if (ev.event !== 'PostToolUse' || (ev.tool_name !== 'Agent' && ev.tool_name !== 'Task')) continue;
    const r = ev.tool_response;
    const named = !!r && typeof r === 'object' && (r as { agentId?: unknown }).agentId === agentId;
    const text = textOf(r);
    if (text && (named || text.includes(agentId))) return text;
  }
  for (let i = events.length - 1; i >= 0; i--) {
    const ev = events[i];
    if (ev.event === 'SubagentStop' && ev.agent_id === agentId && ev.last_assistant_message) return ev.last_assistant_message;
  }
  return fallback || null;
}
