import type { Session, Subagent, Trail } from '../shared';
import { modelInfo, engineOf } from '../models.ts';
import { countTokens, failed, lastActivity, QUIET_AFTER_MS, shortAge, toolPhraseNow, fullWorkerName, plainText, cleanType } from './live.ts';

/** Colour family for a branch. Grok is its own family even though it runs inside Cursor. */
export type TreeEngine = 'claude' | 'codex' | 'cursor' | 'grok' | 'antigravity';
export type BranchStatus = 'running' | 'quiet' | 'waiting' | 'done' | 'failed';
export type LeafKind = 'read' | 'edit' | 'search' | 'run' | 'web' | 'browser' | 'agent' | 'other';

export interface ToolCall { ts: number; kind: LeafKind; name: string; text: string }
/** Tool calls of one kind on one branch, in time order. */
export interface LeafGroup { kind: LeafKind; count: number; first: number; last: number }

export interface Branch {
  id: string;
  /** null for the trunk (the chat itself). */
  parentId: string | null;
  depth: number;
  /** The worker's name, whole. */
  name: string;
  /** Task text that tells workers with the same name apart; the tree may cut it at a word boundary. */
  task: string | null;
  agentType: string;
  engine: TreeEngine;
  /** Model doing the work, for wrappers the model named on the prompt's Model: line. */
  modelId: string | null;
  modelLabel: string;
  reason: string | null;
  start: number;
  /** null while running at the cutoff. */
  end: number | null;
  tokens: number;
  status: BranchStatus;
  tools: ToolCall[];
  leaves: LeafGroup[];
  /** Present-tense step for a running branch ("editing Home.tsx"), else null. */
  step: string | null;
  /** Final message when the branch returned. */
  result: string | null;
  /** What a waiting branch asks for: the tool and its command or summary, else the permission message. */
  request: string | null;
  children: string[];
}

export interface CanopyTree {
  sessionKey: string;
  trunk: Branch;
  /** Every branch including the trunk, keyed by id. */
  byId: Map<string, Branch>;
  /** Dispatched branches in start order (trunk excluded). */
  branches: Branch[];
  start: number;
  /** Latest event time at or before the cutoff. */
  end: number;
  /** The cutoff the tree was built for. */
  at: number;
  maxTokens: number;
}

const WRAPPERS: Record<string, TreeEngine> = { codex: 'codex', cursor: 'cursor', grok: 'grok', gemini: 'antigravity', antigravity: 'antigravity' };
const WRAPPER_LABEL: Record<TreeEngine, string> = { claude: 'Claude', codex: 'Codex GPT', cursor: 'Cursor', grok: 'Grok Build', antigravity: 'Antigravity' };

export function leafKind(tool: string | undefined): LeafKind {
  if (!tool) return 'other';
  if (tool === 'Read' || tool === 'NotebookRead') return 'read';
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool)) return 'edit';
  if (tool === 'Grep' || tool === 'Glob' || tool === 'ToolSearch') return 'search';
  if (tool === 'Bash' || tool === 'PowerShell') return 'run';
  if (tool === 'WebFetch' || tool === 'WebSearch') return 'web';
  if (/browser_|chrome-devtools|playwright/.test(tool)) return 'browser';
  if (tool === 'Agent' || tool === 'Task') return 'agent';
  return 'other';
}


/** Model and engine for a worker. CLI wrappers carry the real model on a "Model:" prompt line. */
export function workerModel(worker: Session | Subagent): { id: string | null; label: string; engine: TreeEngine } {
  const type = 'agent_type' in worker ? worker.agent_type : null;
  const wrapper = type ? WRAPPERS[type] : undefined;
  const named = 'prompt' in worker ? worker.prompt?.match(/^Model:\s*([\w.\-\[\]]+)/m)?.[1]?.replace(/\.+$/, '') : undefined;
  // What the engine reported running beats the prompt's Model line, which can quote another model.
  const id = wrapper ? ('engine_model' in worker ? worker.engine_model : undefined) ?? named ?? null : worker.model;
  const label = id ? modelInfo(id)?.label ?? prettyModel(id) : wrapper ? WRAPPER_LABEL[wrapper] : 'Model unknown';
  let engine: TreeEngine = wrapper ?? engineOf(id);
  if (/grok/i.test(id ?? '')) engine = 'grok';
  else if (/gemini/i.test(id ?? '')) engine = 'antigravity';
  return { id, label, engine };
}

function prettyModel(id: string) {
  return id.replace(/^claude-/, '').replace(/-\d{8}$/, '').replace(/\[.*\]$/, '').replace(/(\d)-(\d)/, '$1.$2').replace(/-/g, ' ')
    .replace(/\b(opus|sonnet|haiku|fable|gpt|astra|sol|luna|composer|grok|gemini|fast|high)\b/gi, s => s.toLowerCase() === 'gpt' ? 'GPT' : s[0].toUpperCase() + s.slice(1));
}

const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN);

function toolCalls(trail: Trail[], at: number, owner: string): ToolCall[] {
  const calls: ToolCall[] = [];
  for (const entry of trail) {
    if (entry.kind !== 'tool') continue;
    if (entry.agent_id && entry.agent_id !== owner) continue;
    const ts = ms(entry.ts);
    if (!(ts <= at)) continue;
    calls.push({ ts, kind: leafKind(entry.tool_name), name: entry.tool_name || 'Tool', text: plainText(entry.text || '') });
  }
  return calls.sort((a, b) => a.ts - b.ts);
}

function groupLeaves(tools: ToolCall[]): LeafGroup[] {
  const groups = new Map<LeafKind, LeafGroup>();
  for (const call of tools) {
    const group = groups.get(call.kind);
    if (group) { group.count++; group.last = call.ts; } else groups.set(call.kind, { kind: call.kind, count: 1, first: call.ts, last: call.ts });
  }
  return [...groups.values()].sort((a, b) => a.first - b.first);
}

/**
 * Builds the tree as it stood at `at` (default: now). Branches that start after the cutoff are left out,
 * tool calls after it are dropped, and a branch that ended after it reads as running.
 */
export function buildTree(session: Session, { at = Date.now(), now = at }: { at?: number; now?: number } = {}): CanopyTree {
  const start = ms(session.started) || Date.now();
  const live = at >= now;
  const byId = new Map<string, Branch>();
  let latest = start;

  const mainTools = toolCalls(session.trail, at, session.key);
  const trunkModel = workerModel(session);
  const chatActive = session.status === 'working' || session.status === 'waiting';
  const lastMain = Math.min(at, lastActivity(session));
  const trunk: Branch = {
    id: session.key, parentId: null, depth: 0, name: 'Main chat', task: null, agentType: session.host, engine: trunkModel.engine,
    modelId: trunkModel.id, modelLabel: trunkModel.label, reason: session.ask ? plainText(session.ask) : null,
    start, end: (live && !chatActive) || (!live && lastActivity(session) <= at) ? lastMain : null,
    // Past moments scale tokens by how many of the chat's tool calls had happened by then.
    tokens: live ? countTokens(session) : Math.round(countTokens(session) * mainTools.length / Math.max(1, session.tool_count || mainTools.length)),
    status: !live ? (lastActivity(session) <= at ? 'done' : 'running') : session.status === 'waiting' ? 'waiting' : session.status === 'working' ? (now - lastActivity(session) >= QUIET_AFTER_MS ? 'quiet' : 'running') : 'done',
    tools: mainTools, leaves: groupLeaves(mainTools),
    step: live && session.status === 'working' && session.current_tool ? toolPhraseNow(session.current_tool.name, session.current_tool.summary)
      : !live && mainTools.length ? toolPhraseNow(mainTools.at(-1)!.name, mainTools.at(-1)!.text) : null,
    result: null, request: live && session.status === 'waiting' ? session.waiting_reason ?? null : null, children: [],
  };
  byId.set(trunk.id, trunk);

  const workers = Object.values(session.subagents)
    .filter(w => ms(w.started) <= at)
    .sort((a, b) => a.started.localeCompare(b.started) || a.agent_id.localeCompare(b.agent_id));
  for (const worker of workers) {
    const model = workerModel(worker);
    const begun = ms(worker.started);
    const ended = ms(worker.ended);
    const finished = worker.status === 'done' && !Number.isNaN(ended) && ended <= at;
    const tools = toolCalls(worker.trail, at, worker.agent_id);
    // Quiet means this worker has done nothing for two minutes; an idle chat alone does not make it quiet.
    const quiet = !finished && live && worker.status !== 'waiting' && now - lastActivity(worker) >= QUIET_AFTER_MS;
    const waiting = !finished && live && worker.status === 'waiting';
    const status: BranchStatus = finished ? (failed(worker) ? 'failed' : 'done') : waiting ? 'waiting' : quiet ? 'quiet' : 'running';
    // A waiting worker's latest message is its permission Notification (shared/reduce.mjs).
    const request = !waiting ? null : worker.current_tool ? [worker.current_tool.name, worker.current_tool.command || worker.current_tool.summary].filter(Boolean).join(' ')
      : [...worker.trail].reverse().find(t => t.kind === 'message')?.text ?? null;
    const end = finished ? ended : quiet ? lastActivity(worker) : null;
    latest = Math.max(latest, end ?? begun, ...tools.map(t => t.ts));
    byId.set(worker.agent_id, {
      id: worker.agent_id, parentId: session.key, depth: 1, name: fullWorkerName(worker), task: null, agentType: cleanType(worker.agent_type),
      engine: model.engine, modelId: model.id, modelLabel: model.label, reason: worker.reason, start: begun, end,
      tokens: finished || live ? countTokens(worker) : Math.round(countTokens(worker) * tools.length / Math.max(1, worker.tool_count || tools.length)),
      status, tools, leaves: groupLeaves(tools),
      step: !finished && live && worker.current_tool ? toolPhraseNow(worker.current_tool.name, worker.current_tool.summary) : !finished && tools.length ? toolPhraseNow(tools.at(-1)!.name, tools.at(-1)!.text) : null,
      result: finished ? worker.last_message : null, request, children: [],
    });
  }
  // Parent links, guarding against orphans and cycles in hook history.
  for (const branch of byId.values()) {
    if (branch === trunk) continue;
    const worker = session.subagents[branch.id];
    const seen = new Set([branch.id]);
    let parent = worker.parent;
    while (byId.has(parent) && parent !== session.key && !seen.has(parent)) { seen.add(parent); parent = session.subagents[parent]?.parent; }
    branch.parentId = seen.has(parent) || !byId.has(worker.parent) ? session.key : worker.parent;
  }
  for (const branch of byId.values()) if (branch.parentId) byId.get(branch.parentId)!.children.push(branch.id);
  const depthOf = (b: Branch): number => (b.parentId ? depthOf(byId.get(b.parentId)!) + 1 : 0);
  for (const branch of byId.values()) branch.depth = depthOf(branch);

  distinctNames(session, [...byId.values()].filter(b => b !== trunk));
  latest = Math.max(latest, ...mainTools.map(t => t.ts));
  const branches = [...byId.values()].filter(b => b !== trunk);
  return {
    sessionKey: session.key, trunk, byId, branches, start,
    end: live ? Math.max(latest, Math.min(now, lastActivity(session))) : Math.min(at, Math.max(latest, start)),
    at, maxTokens: Math.max(1, ...branches.map(b => b.tokens)),
  };
}

/** What could tell a worker apart, in order: its description, the prompt's task line (past Reason and Model headers), its last sentence. */
function taskCandidates(w: Subagent): string[] {
  const clean = (t?: string) => plainText(t ?? '').replace(/[.\s]+$/, '');
  const task = (w.prompt ?? '').split('\n').map(t => plainText(t)).find(t => t && !/^(Reason|Model):/i.test(t));
  return [clean(w.description ?? undefined), clean(task), clean(w.last_message?.split(/(?<=[.!?])\s/)[0])];
}

/** Workers that share a name get the task that tells them apart, then a number on the name if the tasks match too, so every label is distinct. */
export function distinctNames(session: Session, branches: Branch[]) {
  const groups = new Map<string, Branch[]>();
  for (const b of branches) groups.set(b.name, [...(groups.get(b.name) ?? []), b]);
  for (const [name, same] of groups) {
    if (same.length < 2) continue;
    // The first candidate that differs among the workers wins; a number is added only where they all match.
    const cands = same.map(b => taskCandidates(session.subagents[b.id]).map(t => (t && t !== name ? t : '')));
    const pick = [0, 1, 2].find(i => new Set(cands.map(c => c[i])).size > 1) ?? cands[0].findIndex(Boolean);
    const tasks = cands.map(c => (pick >= 0 && c[pick] ? c[pick] : null));
    const seen = new Map<string | null, number>();
    same.forEach((b, i) => {
      const n = (seen.get(tasks[i]) ?? 0) + 1;
      seen.set(tasks[i], n);
      b.task = tasks[i];
      if (tasks.filter(x => x === tasks[i]).length > 1) b.name = `${name} (${n})`;
    });
  }
}

/** Every moment something changed, for the replay scrubber's ticks. */
export function treeMoments(session: Session): number[] {
  const stamps = new Set<number>([ms(session.started)]);
  for (const t of session.trail) if (t.kind === 'tool' || t.kind === 'dispatch' || t.kind === 'ask') stamps.add(ms(t.ts));
  for (const w of Object.values(session.subagents)) {
    stamps.add(ms(w.started));
    if (w.ended) stamps.add(ms(w.ended));
    for (const t of w.trail) if (t.kind === 'tool') stamps.add(ms(t.ts));
  }
  return [...stamps].filter(n => !Number.isNaN(n)).sort((a, b) => a - b);
}

const article = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** One plain sentence about what is happening at the tree's cutoff: "Codex Astra is reviewing Home.tsx, 2m in." */
export function followSentence(tree: CanopyTree, now = tree.at): string {
  // In an idle chat, a worker that never reported back is history, not news.
  const chatActive = tree.trunk.status !== 'done';
  const running = tree.branches.filter(b => b.status === 'running' || b.status === 'waiting' || (chatActive && b.status === 'quiet'))
    .sort((a, b) => (b.tools.at(-1)?.ts ?? b.start) - (a.tools.at(-1)?.ts ?? a.start));
  const focus = running[0];
  if (focus) {
    const who = focus.modelLabel === 'Model unknown' ? focus.name : `${focus.modelLabel} (${focus.name})`;
    const age = shortAge(Math.max(0, Math.min(now, tree.at) - focus.start));
    const what = focus.status === 'waiting' ? 'is waiting for you' : focus.status === 'quiet' ? 'has gone quiet' : focus.step ? `is ${focus.step}` : 'is working';
    const busy = running.filter(b => b !== focus && (b.status === 'running' || b.status === 'waiting')).length;
    const others = busy ? ` ${article(busy, 'other worker')} running.` : '';
    return `${who} ${what}, ${age} in.${others}`;
  }
  const { trunk } = tree;
  if (trunk.status === 'waiting') return 'The chat is waiting for you.';
  if (trunk.status === 'quiet') return `${trunk.modelLabel} has gone quiet in the main chat.`;
  if (trunk.status === 'running' && trunk.step) return `${trunk.modelLabel} is ${trunk.step}.`;
  if (trunk.status === 'running') return `${trunk.modelLabel} is working in the main chat.`;
  const done = tree.branches.filter(b => b.status === 'done').length;
  const failedCount = tree.branches.filter(b => b.status === 'failed').length;
  if (!tree.branches.length) return 'Nothing running. This chat sent no workers.';
  const silent = tree.branches.filter(b => b.status === 'quiet').length;
  return `Nothing running. ${article(done, 'worker')} returned${failedCount ? `, ${failedCount} failed` : ''}${silent ? `, ${silent} never reported back` : ''}.`;
}
