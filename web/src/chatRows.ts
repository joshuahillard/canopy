import type { Session, Subagent } from './shared';
import type { SessionHistory, ChatItem, ToolPermission } from './useSession';
import type { AttachmentMeta, HandoffSide } from './api';
import { completeTrail, dispatchTask } from './trailText';
import { toolOutputText } from './toolOutput';
import { isAutomaticContinuation } from './chatActions';

export const basename = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
const record = (input: unknown): Record<string, unknown> => input && typeof input === 'object' ? input as Record<string, unknown> : {};
const reasonOf = (prompt: string) => /^\s*Reason:\s*(.+)/i.exec(prompt)?.[1]?.trim();

export type Step = { name: string; input: unknown; output: string | null; isError?: boolean; nested?: DispatchRow; permission?: ToolPermission; ts?: string };
export function stepLabel(step: Step, running = false): { label: string; verb: string; noun: string } {
  const input = record(step.input);
  const fallback = typeof step.input === 'string' && step.input !== step.name ? step.input : '';
  const field = (...names: string[]) => {
    for (const name of names) {
      const value = input[name] ?? record(input.message)[name];
      if (typeof value === 'string' && value.trim()) return value;
      if (input._truncated && typeof input.text === 'string') {
        const match = new RegExp(`"${name}"\\s*:\\s*("(?:[^"\\\\]|\\\\.)*")`).exec(input.text);
        if (match) { try { return JSON.parse(match[1]) as string; } catch { /* incomplete saved JSON */ } }
      }
    }
    return undefined;
  };
  const tense = (past: string, present: string) => running ? present : past;
  const name = (step.name ?? '').replace(/^mcp__.*?__/, '');
  if (name === 'Bash') {
    // Live steps carry the server's summary ("Ran npx tsc"); a raw command stays as typed.
    const description = field('description')?.replace(/^(?:run|ran)\s+/i, '');
    const text = description || field('command') || (fallback ?? '').replace(/^Ran /, '') || 'command';
    return { label: `${tense('Ran', 'Running')} ${text}`, verb: 'Ran', noun: 'command' };
  }
  if (['Read', 'Edit', 'Write'].includes(name)) {
    const verb = name === 'Read' ? 'Read' : name === 'Edit' ? 'Edited' : 'Wrote';
    const present = name === 'Read' ? 'Reading' : name === 'Edit' ? 'Editing' : 'Writing';
    return { label: `${tense(verb, present)} ${basename(field('file_path', 'path') || fallback || 'file')}`, verb, noun: 'file' };
  }
  if (name === 'Grep' || name === 'Glob') return { label: `${tense('Searched', 'Searching')} ${field('pattern') || basename(field('file_path', 'path') || fallback) || 'files'}`, verb: 'Searched', noun: 'search' };
  if (name === 'SendMessage') {
    const recipient = field('to', 'recipient', 'target', 'recipient_id') || 'recipient not saved';
    const subject = field('summary', 'subject', 'content', 'message');
    return { label: `${tense('Messaged', 'Messaging')} ${recipient}${subject ? `: ${subject}` : ' (subject not saved)'}`, verb: 'Sent', noun: 'message' };
  }
  if (/screenshot/i.test(name)) return { label: tense('Took a screenshot', 'Taking a screenshot'), verb: 'Took', noun: 'screenshot' };
  if (/^(browser_)?click$/.test(name)) return { label: tense('Clicked', 'Clicking'), verb: 'Made', noun: 'click' };
  if (/^(browser_)?navigate$/.test(name)) return { label: tense('Opened page', 'Opening page'), verb: 'Opened', noun: 'page' };
  if (name === 'browser_resize') return { label: tense('Resized browser', 'Resizing browser'), verb: 'Resized', noun: 'window' };
  const words = (name ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_+/g, ' ').toLowerCase();
  return { label: `${tense('Used', 'Using')} ${words}`, verb: 'Used', noun: 'tool' };
}

const stepTime = (ts?: string) => {
  const at = ts ? new Date(ts) : null;
  return at && !Number.isNaN(at.getTime()) ? `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}` : '';
};

/** A foreman_record_workflow call, read as the receipt it leaves; null for any other step. */
export function receiptOf(step: Step): { workflow: string; phase: string; time: string } | null {
  if ((step.name ?? '').replace(/^mcp__.*?__/, '') !== 'foreman_record_workflow') return null;
  const { workflow, phase } = record(step.input);
  return typeof workflow === 'string' && workflow ? { workflow, phase: typeof phase === 'string' ? phase : 'start', time: stepTime(step.ts) } : null;
}

export type DispatchRow = Extract<Row, { kind: 'dispatch' }>;
export type Row =
  | { kind: 'message'; key: string; ts?: string; text: string; mine: boolean; streaming?: boolean; captureLimited?: boolean; attachments?: AttachmentMeta[] }
  | { kind: 'continuation'; key: string }
  | { kind: 'tools'; key: string; steps: Step[] }
  | { kind: 'dispatch'; key: string; agentId?: string; agentType: string; task: string; reason: string; steps: Step[]; result?: string; permission?: ToolPermission }
  | { kind: 'error'; key: string; text: string }
  | { kind: 'stopped'; key: string }
  | { kind: 'handoff'; key: string; ts: string; from: HandoffSide; to: HandoffSide; brief?: string };

function appendTool(rows: Row[], key: string, step: Step) {
  if (step.name === 'ToolSearch') return;
  const last = rows.at(-1);
  if (last?.kind === 'tools' && stepLabel(last.steps[0]).noun === stepLabel(step).noun && stepLabel(last.steps[0]).verb === stepLabel(step).verb) last.steps.push(step);
  else rows.push({ kind: 'tools', key, steps: [step] });
}

function matchAgent(agents: Subagent[], prompt: string): Subagent | undefined {
  const found = agents.findIndex((a) => !!prompt && (a.prompt?.startsWith(prompt) || (reasonOf(prompt) && a.reason === reasonOf(prompt))));
  return found < 0 ? undefined : agents.splice(found, 1)[0];
}

// A worker's own tool calls and closing reply, read from its trail, so a dispatch can open onto its work.
function agentWork(agent: Subagent | undefined, all: Subagent[]): { steps: Step[]; result?: string } {
  const trail = agent?.trail ?? [];
  const crew = all.filter(a => a.parent === agent?.agent_id);
  const done = new Map(trail.filter(t => t.kind === 'tool_done' && t.tool_use_id).map(t => [t.tool_use_id, t.text]));
  const steps = trail.filter(t => t.kind === 'tool' && t.tool_name !== 'ToolSearch').map(t => {
    const output = t.tool_use_id ? done.get(t.tool_use_id) : undefined;
    const step: Step = { name: t.tool_name || 'Tool', input: t.text, output: output === undefined ? (agent?.ended ? '' : null) : toolOutputText(output) };
    if (t.tool_name === 'Agent' || t.tool_name === 'Task') {
      const worker = matchAgent(crew, t.text) ?? crew.shift();
      if (worker) step.nested = { kind: 'dispatch', key: `${worker.agent_id}`, agentId: worker.agent_id, agentType: worker.agent_type || 'agent', task: dispatchTask([worker.description], t.text), reason: worker.reason || reasonOf(t.text) || 'No Reason provided', ...agentWork(worker, all) };
    }
    return step;
  });
  const result = trail.filter(t => (t.kind === 'end' || t.kind === 'message') && t.text.trim()).at(-1)?.text;
  return { steps, result };
}

export function conversationRows(items: ChatItem[] | null, session: Session | null, history: SessionHistory): Row[] {
  const rows: Row[] = [];
  const message = (key: string, text: string, mine: boolean, streaming = false, captureLimited = false, ts?: string, attachments?: AttachmentMeta[]) => {
    const hasAtt = !!attachments?.length;
    if ((!text.trim() || /^(?:assistant|user|you):\s*$/i.test(text.trim())) && !hasAtt) return;
    if (mine && text.trim() && isAutomaticContinuation(text)) {
      if (rows.at(-1)?.kind !== 'continuation') rows.push({ kind: 'continuation', key });
    } else rows.push({ kind: 'message', key, ts, text, mine, streaming, captureLimited, ...(attachments?.length ? { attachments } : {}) });
  };
  const all = Object.values(session?.subagents ?? {}).sort((a, b) => a.started.localeCompare(b.started));
  const crewOf = new Set(all.map(a => a.agent_id));
  const agents = all.filter(a => !crewOf.has(a.parent));
  const dispatches = new Set<string>();
  if (items) {
    for (const item of items) {
      if (item.kind === 'user' || item.kind === 'assistant') message(item.key, item.text, item.kind === 'user', item.kind === 'assistant' && item.streaming, false, item.ts, item.kind === 'user' ? item.attachments : undefined);
      else if (item.kind === 'tool') {
        if (item.name === 'Agent' || item.name === 'Task') {
          const dispatchId = item.id || `${item.ts}:${JSON.stringify(item.input)}`;
          if (dispatches.has(dispatchId)) continue;
          dispatches.add(dispatchId);
          const input = record(item.input);
          const prompt = typeof input.prompt === 'string' ? input.prompt : '';
          const agent = matchAgent(agents, prompt);
          rows.push({ kind: 'dispatch', key: item.key, agentId: agent?.agent_id, agentType: agent?.agent_type || String(input.subagent_type ?? input.agent_type ?? 'agent'), task: dispatchTask([agent?.description, input.description, input.task_name], prompt), reason: agent?.reason || reasonOf(prompt) || 'No Reason provided', ...agentWork(agent, all), permission: item.permission });
        } else appendTool(rows, item.key, { name: item.name, input: item.input, output: item.result ? toolOutputText(item.result.content) : null, isError: item.result?.isError, permission: item.permission, ts: item.ts });
      } else if (item.kind === 'handoff') rows.push({ kind: 'handoff', key: item.key, ts: item.ts, from: item.from, to: item.to, brief: item.brief });
      else if (item.kind === 'error') rows.push({ kind: 'error', key: item.key, text: item.message });
      else if (item.kind === 'result' && item.isError) rows.push(item.text ? { kind: 'error', key: item.key, text: item.text } : { kind: 'stopped', key: item.key });
    }
    return rows;
  }
  const trail = completeTrail(session?.trail ?? [], history.events, history.texts);
  const results = new Map(trail.filter((t) => t.kind === 'tool_done' && t.tool_use_id).map((t) => [t.tool_use_id, t.text]));
  const toolTexts = new Map(trail.filter((t) => t.kind === 'tool' && t.tool_use_id && (t.tool_name === 'Agent' || t.tool_name === 'Task')).map((t) => [t.tool_use_id, t.text]));
  trail.forEach((item, index) => {
    const key = `${index}-${item.ts}`;
    if (item.kind === 'ask' || item.kind === 'say' || item.kind === 'message') message(key, item.text, item.kind === 'ask', false, 'captureLimited' in item && !!item.captureLimited, item.ts);
    else if (item.kind === 'dispatch') {
      const dispatchId = item.tool_use_id || `${item.ts}:${item.text}`;
      if (dispatches.has(dispatchId)) return;
      dispatches.add(dispatchId);
      const input = record(item.tool_use_id ? history.tools.get(item.tool_use_id)?.tool_input : undefined);
      const agent = matchAgent(agents, item.text);
      rows.push({ kind: 'dispatch', key, agentId: agent?.agent_id, agentType: agent?.agent_type || String(input.subagent_type || input.agent_type || 'agent'), task: dispatchTask([agent?.description, input.description, input.task_name, toolTexts.get(item.tool_use_id)], item.text), reason: agent?.reason || reasonOf(item.text) || 'No Reason provided', ...agentWork(agent, all) });
    } else if (item.kind === 'tool' && item.tool_name !== 'Agent' && item.tool_name !== 'Task') {
      const event = item.tool_use_id ? history.tools.get(item.tool_use_id) : undefined;
      const response = record(event?.tool_response);
      const output = event?.tool_response;
      const saved = item.tool_use_id ? results.get(item.tool_use_id) : undefined;
      const isError = event?.event === 'PostToolUseFailure' || response.is_error === true || response.isError === true || response.success === false || (typeof response.exit_code === 'number' && response.exit_code !== 0);
      appendTool(rows, key, { name: item.tool_name || 'Tool', input: event?.tool_input ?? item.text, output: output !== undefined ? toolOutputText(output) : saved !== undefined ? toolOutputText(saved) : isError ? 'Tool failed.' : session?.status === 'working' ? null : '', isError, ts: item.ts });
    }
  });
  return rows;
}

export type ToolRow = Extract<Row, { kind: 'tools' | 'dispatch' }>;

type Flow = { kind: string; key: string; rows?: ToolRow[]; mine?: boolean };

/** One run per turn: every run between a user message (or continuation) and the next is merged and placed after the turn's reply. */
export function placeRuns<B extends Flow>(blocks: B[]): B[] {
  const out: B[] = [];
  let runs: B[] = [];
  const flush = () => {
    if (runs.length) out.push({ ...runs[0], rows: runs.flatMap(r => r.rows ?? []) });
    runs = [];
  };
  for (const block of blocks) {
    if (block.kind === 'run') runs.push(block);
    else {
      if (block.kind === 'continuation' || (block.kind === 'message' && block.mine)) flush();
      out.push(block);
    }
  }
  flush();
  return out;
}
