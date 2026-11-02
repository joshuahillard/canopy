import type { Session, Trail } from '../shared';
import type { Worker } from '../flowLayout';

export interface LiveEvent { id: string; agentId: string; ts: string; text: string }
export const plainText = (text: string) => text.replace(/[\u2013\u2014]/g, ', ').replace(/\s+/g, ' ').trim();
export const countTokens = (worker: Worker) => (worker.tokens?.input || 0) + (worker.tokens?.output || 0);
export const formatTokens = (n: number) => n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}m` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);

export function currentStep(worker: Worker) {
  if (worker.status === 'done' || worker.status === 'ended') return 'Finished';
  return plainText(worker.current_tool?.summary || [...worker.trail].reverse().find(t => t.kind === 'say' && t.text)?.text ||
    (worker.status === 'waiting' ? 'Waiting for your input' : worker.status === 'working' ? 'Working on the request' : worker.status === 'stale' ? 'No recent update' : 'Ready for the next step'));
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
      const detail = plainText(entry.text || entry.tool_name || 'a step');
      let text: string;
      switch (entry.kind) {
        case 'start': text = `${name} started ${modelLabel(subject)}`; break;
        case 'end': text = `${name} finished, ${formatTokens(countTokens(subject))} tokens`; break;
        case 'tool': {
          const verb = entry.tool_name === 'Read' ? 'read' : entry.tool_name === 'Edit' ? 'edited' : entry.tool_name === 'Write' ? 'wrote' : entry.tool_name === 'Grep' || entry.tool_name === 'Glob' ? 'searched for' : 'ran';
          text = `${name} ${verb} ${detail}`;
          break;
        }
        case 'tool_done': {
          const started = entry.tool_use_id ? trail.find(t => t.kind === 'tool' && t.tool_use_id === entry.tool_use_id) : undefined;
          text = `${name} completed ${plainText(started?.text || entry.tool_name || 'a step')}`;
          break;
        }
        case 'dispatch': {
          const reason = entry.text.match(/^Reason:\s*(.+)/m)?.[1];
          text = `${name} dispatched a worker${reason ? `: ${reason}` : ''}`;
          break;
        }
        case 'ask': text = `${name} received a request: ${detail}`; break;
        default: text = `${name}: ${detail}`;
      }
      const id = `${agentId}:${entry.ts}:${entry.kind}:${entry.tool_use_id || ''}`;
      events.set(id, { id, agentId, ts: entry.ts, text: plainText(text) });
    }
  }
  return [...events.values()].sort((a, b) => b.ts.localeCompare(a.ts) || a.id.localeCompare(b.id)).slice(0, 30);
}
