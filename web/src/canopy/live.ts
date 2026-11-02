import type { Session, Trail } from '../shared';
import type { Worker } from '../flowLayout';

export interface LiveEvent { id: string; agentId: string; ts: string; text: string }
export const plainText = (text: string) => text.replace(/[–—]/g, ', ').replace(/\s+/g, ' ').trim();
export const countTokens = (worker: Worker) => (worker.tokens?.input || 0) + (worker.tokens?.output || 0);
export const formatTokens = (n: number) => n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}m` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);

const fileName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() || path;
/** Bash summaries are either a plain-English description ("Delete Home screenshot") or a command. */
const isDescription = (text: string) => /^[A-Z]/.test(text) && / /.test(text) && !/[|&;$<>\\/]/.test(text);

const BROWSER: Record<string, string> = {
  browser_navigate: 'opened a page in the browser', browser_navigate_back: 'went back a page', browser_evaluate: 'checked the page',
  browser_take_screenshot: 'took a screenshot', browser_snapshot: 'read the page', browser_click: 'clicked on the page',
  browser_type: 'typed into the page', browser_resize: 'resized the browser', browser_wait_for: 'waited for the page',
  browser_console_messages: 'read the browser console', browser_close: 'closed the browser', browser_press_key: 'pressed a key in the browser',
  browser_hover: 'hovered over the page', browser_fill_form: 'filled in a form', browser_tabs: 'switched browser tabs',
  browser_network_requests: 'read the network log', browser_run_code_unsafe: 'ran code in the browser', browser_find: 'looked for something on the page',
};

/** One plain phrase, past tense, for a tool call: "edited Flow.tsx", "took a screenshot". */
export function toolPhrase(name: string | undefined, summary: string): string {
  const detail = plainText(summary);
  const text = detail && detail !== name ? detail : '';
  switch (name) {
    case 'Read': return text ? `read ${fileName(text)}` : 'read a file';
    case 'Edit': case 'Write': case 'MultiEdit': case 'NotebookEdit': return text ? `edited ${fileName(text)}` : 'edited a file';
    case 'Grep': case 'Glob': return text ? `searched for ${text}` : 'searched the code';
    case 'Agent': return text ? `sent ${text}` : 'sent a worker';
    case 'Bash': return text ? (isDescription(text) ? `ran a command: ${text}` : `ran ${text}`) : 'ran a command';
    case 'WebFetch': return text ? `fetched ${text}` : 'fetched a page';
    case 'WebSearch': return text ? `searched the web for ${text}` : 'searched the web';
    case 'TodoWrite': return 'updated its task list';
    case 'Skill': return text ? `loaded the ${text} skill` : 'loaded a skill';
    case 'ToolSearch': return 'looked up a tool';
    case 'AskUserQuestion': return 'asked you a question';
  }
  if (name) {
    const browser = name.match(/browser_[a-z_]+$/)?.[0];
    if (browser) return BROWSER[browser] ?? `used the browser to ${browser.replace(/^browser_/, '').replace(/_/g, ' ')}`;
    if (name.startsWith('mcp__')) {
      const parts = name.split('__');
      return `used ${parts[1]?.replace(/[-_]/g, ' ')} to ${parts.slice(2).join(' ').replace(/[-_]/g, ' ')}`;
    }
  }
  return text ? `ran ${text}` : `used ${name || 'a tool'}`;
}

/** Present tense version for a node's current step: "editing Flow.tsx". */
export function toolPhraseNow(name: string | undefined, summary: string): string {
  const past = toolPhrase(name, summary);
  const map: [RegExp, string][] = [[/^read /, 'reading '], [/^edited /, 'editing '], [/^searched /, 'searching '], [/^sent /, 'sending '], [/^ran /, 'running '],
    [/^fetched /, 'fetching '], [/^opened /, 'opening '], [/^took /, 'taking '], [/^checked /, 'checking '], [/^clicked /, 'clicking '], [/^typed /, 'typing '],
    [/^resized /, 'resizing '], [/^waited /, 'waiting '], [/^closed /, 'closing '], [/^pressed /, 'pressing '], [/^hovered /, 'hovering '], [/^filled /, 'filling '],
    [/^switched /, 'switching '], [/^looked /, 'looking '], [/^used /, 'using '], [/^went /, 'going '], [/^updated /, 'updating '], [/^loaded /, 'loading '], [/^asked /, 'asking ']];
  for (const [from, to] of map) if (from.test(past)) return past.replace(from, to);
  return past;
}

export function currentStep(worker: Worker) {
  if (worker.status === 'done' || worker.status === 'ended') return 'Finished';
  if (worker.current_tool) {
    const summary = plainText(worker.current_tool.summary);
    if (worker.current_tool.name === 'Bash' && isDescription(summary)) return summary;
    const step = toolPhraseNow(worker.current_tool.name, worker.current_tool.summary);
    return step[0].toUpperCase() + step.slice(1);
  }
  const said = [...worker.trail].reverse().find(t => t.kind === 'say' && t.text)?.text;
  return plainText(said || (worker.status === 'waiting' ? 'Waiting for your input' : worker.status === 'working' ? 'Working on the request' : worker.status === 'stale' ? 'No recent update' : 'Ready for the next step'));
}

export function liveEvents(session: Session, modelLabel: (worker: Worker) => string): LiveEvent[] {
  const events = new Map<string, LiveEvent>();
  const workers: [string, Worker][] = [[session.key, session], ...Object.entries(session.subagents)];
  for (const [ownerId, worker] of workers) {
    const trail: Trail[] = [...worker.trail];
    if (!trail.some(t => t.kind === 'start' && (!t.agent_id || t.agent_id === ownerId)))
      trail.push({ ts: worker.started, kind: 'start', text: '', iteration: 0 });
    if (worker.current_tool && !trail.some(t => t.kind === 'tool' && t.ts === worker.current_tool?.since))
      trail.push({ ts: worker.current_tool.since, kind: 'tool', text: worker.current_tool.summary, tool_name: worker.current_tool.name, tool_use_id: worker.current_tool.tool_use_id ?? undefined, iteration: 0 });
    if ('ended' in worker && worker.ended && !trail.some(t => t.kind === 'end'))
      trail.push({ ts: worker.ended, kind: 'end', text: '', iteration: 0 });
    for (const entry of trail) {
      const agentId = entry.agent_id && session.subagents[entry.agent_id] ? entry.agent_id : ownerId;
      const subject = session.subagents[agentId] || worker;
      const name = 'agent_type' in subject ? subject.agent_type || 'Worker' : 'Main session';
      const who = 'agent_type' in subject ? `${name} on ${modelLabel(subject)}` : name;
      const detail = plainText(entry.text || entry.tool_name || 'a step');
      let text: string;
      switch (entry.kind) {
        case 'start': text = `${name} started on ${modelLabel(subject)}`; break;
        case 'end': text = `${name} finished, ${formatTokens(countTokens(subject))} tokens`; break;
        case 'tool': text = `${who} ${toolPhrase(entry.tool_name, entry.text)}`; break;
        case 'tool_done': continue;
        case 'dispatch': {
          const reason = entry.text.match(/^Reason:\s*(.+)/m)?.[1];
          text = `${name} sent a worker${reason ? `: ${reason}` : ''}`;
          break;
        }
        case 'ask': text = `You asked: ${detail}`; break;
        case 'say': case 'message': text = `${name} said: ${detail}`; break;
        default: text = `${name}: ${detail}`;
      }
      const id = `${agentId}:${entry.ts}:${entry.kind}:${entry.tool_use_id || ''}`;
      events.set(id, { id, agentId, ts: entry.ts, text: plainText(text) });
    }
  }
  return [...events.values()].sort((a, b) => b.ts.localeCompare(a.ts) || a.id.localeCompare(b.id)).slice(0, 40);
}
