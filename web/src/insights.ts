import type { HookEvent, Session, State } from './shared';

export interface Insight {
  id: string;
  kind: 'waiting' | 'failed-twice' | 'slow-tool' | 'no-reason' | 'stale' | 'idle-subagent' | 'top-tool';
  severity: 'info' | 'warn' | 'bad';
  title: string;
  evidence: string;
  rule: string;
  sessionKey?: string;
}

const WAIT_MS = 5 * 60_000;
const SLOW_MS = 2 * 60_000;
const FAIL_RE = /error|failed/i;
const REASON_RULE = 'Start every subagent prompt with "Reason: <why this worker>" so the board can show the decision.';
const SLOW_RULE = 'Add a timeout to long commands and run them in the background so the session can keep working.';

const ms = (iso: string | null | undefined) => (iso ? Date.parse(iso) || 0 : 0);
const mins = (n: number) => `${Math.max(1, Math.round(n / 60_000))} min`;
const label = (s: Session) => s.project ?? s.session_id.slice(0, 8);
const text = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v));

interface ToolRun { key: string; tool: string; command: string; failed: boolean }

function commandOf(input: unknown): string {
  if (input && typeof input === 'object') {
    const o = input as Record<string, unknown>;
    for (const f of ['command', 'file_path', 'pattern', 'path', 'url']) if (typeof o[f] === 'string') return o[f] as string;
  }
  return text(input);
}

function runsFromEvents(events: HookEvent[], since: number): ToolRun[] {
  const cmd = new Map<string, string>();
  const runs: ToolRun[] = [];
  for (const e of events) {
    const type = e.event ?? e.hook_event_name;
    if (type === 'PreToolUse' && e.tool_use_id) cmd.set(e.tool_use_id, commandOf(e.tool_input));
    if (type === 'PostToolUse' && ms(e.ts) >= since) {
      runs.push({
        key: `${e.host}:${e.session_id}`,
        tool: e.tool_name ?? 'unknown',
        command: (e.tool_use_id && cmd.get(e.tool_use_id)) || commandOf(e.tool_input),
        failed: FAIL_RE.test(text(e.tool_response)),
      });
    }
  }
  return runs;
}

function runsFromTrails(state: State, since: number): ToolRun[] {
  const runs: ToolRun[] = [];
  for (const ses of Object.values(state.sessions)) {
    const trails = [ses.trail, ...Object.values(ses.subagents).map((a) => a.trail)];
    for (const trail of trails) {
      const cmd = new Map<string, string>();
      for (const t of trail) {
        if (t.kind === 'tool' && t.tool_use_id) cmd.set(t.tool_use_id, t.text);
        if (t.kind === 'tool_done' && ms(t.ts) >= since) {
          runs.push({
            key: ses.key,
            tool: t.tool_name ?? 'unknown',
            command: (t.tool_use_id && cmd.get(t.tool_use_id)) || '',
            failed: FAIL_RE.test(t.text),
          });
        }
      }
    }
  }
  return runs;
}

/** events may be null before replay data loads; tool statistics then come from session trails. */
export function computeInsights(state: State, events: HookEvent[] | null, now: number): Insight[] {
  const out: Insight[] = [];
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const runs = events ? runsFromEvents(events, midnight.getTime()) : runsFromTrails(state, midnight.getTime());

  for (const s of Object.values(state.sessions)) {
    const alive = s.status !== 'ended' && s.status !== 'stale';
    if (s.status === 'waiting' && now - ms(s.last_seen) > WAIT_MS) {
      const age = now - ms(s.last_seen);
      out.push({
        id: `waiting:${s.key}`, kind: 'waiting', severity: age > 4 * WAIT_MS ? 'bad' : 'warn', sessionKey: s.key,
        title: `${label(s)} has waited ${mins(age)} on you`,
        evidence: s.waiting_reason ?? 'The session is blocked and no reason was recorded.',
        rule: 'Route permission prompts to a phone notification, or pre-approve the commands this session keeps asking about.',
      });
    }
    if (s.status === 'stale') {
      out.push({
        id: `stale:${s.key}`, kind: 'stale', severity: 'bad', sessionKey: s.key,
        title: `${label(s)} stopped reporting`,
        evidence: `Marked working but silent for ${mins(now - ms(s.last_seen))} on ${s.host}.`,
        rule: 'Check whether the session crashed or hung, then end or resume it instead of leaving it marked as working.',
      });
    }
    if (alive && s.current_tool && now - ms(s.current_tool.since) > SLOW_MS) {
      out.push({
        id: `slow:${s.key}`, kind: 'slow-tool', severity: 'warn', sessionKey: s.key,
        title: `${s.current_tool.name} running ${mins(now - ms(s.current_tool.since))} in ${label(s)}`,
        evidence: s.current_tool.summary || s.current_tool.name,
        rule: SLOW_RULE,
      });
    }
    for (const p of s.pending_dispatches) {
      if (p.reason) continue;
      out.push({
        id: `noreason-p:${s.key}:${p.tool_use_id ?? p.prompt.slice(0, 20)}`, kind: 'no-reason', severity: 'warn', sessionKey: s.key,
        title: `Dispatch in ${label(s)} has no Reason line`,
        evidence: p.description ?? p.prompt.slice(0, 120),
        rule: REASON_RULE,
      });
    }
    for (const a of Object.values(s.subagents)) {
      const name = a.agent_type ?? a.agent_id.slice(0, 8);
      if (!a.reason) {
        out.push({
          id: `noreason:${s.key}:${a.agent_id}`, kind: 'no-reason', severity: 'warn', sessionKey: s.key,
          title: `${name} in ${label(s)} was dispatched without a Reason`,
          evidence: a.description ?? a.prompt?.slice(0, 120) ?? 'No prompt recorded.',
          rule: REASON_RULE,
        });
      }
      if (a.status === 'done' && a.tool_count === 0) {
        out.push({
          id: `idlesub:${s.key}:${a.agent_id}`, kind: 'idle-subagent', severity: 'info', sessionKey: s.key,
          title: `${name} finished without any tool calls`,
          evidence: a.reason ?? a.description ?? `Subagent in ${label(s)} answered from the prompt alone.`,
          rule: 'If a task needs no tools, do it in the parent session instead of paying for a subagent.',
        });
      }
      if (alive && a.status === 'working' && a.current_tool && now - ms(a.current_tool.since) > SLOW_MS) {
        out.push({
          id: `slow:${s.key}:${a.agent_id}`, kind: 'slow-tool', severity: 'warn', sessionKey: s.key,
          title: `${a.current_tool.name} running ${mins(now - ms(a.current_tool.since))} in ${name}`,
          evidence: a.current_tool.summary || a.current_tool.name,
          rule: SLOW_RULE,
        });
      }
    }
  }

  const fails = new Map<string, { run: ToolRun; n: number }>();
  for (const r of runs) {
    if (!r.failed || !r.command) continue;
    const k = JSON.stringify([r.key, r.tool, r.command]);
    const hit = fails.get(k);
    if (hit) hit.n += 1; else fails.set(k, { run: r, n: 1 });
  }
  for (const [k, { run, n }] of fails) {
    if (n < 2) continue;
    const s = state.sessions[run.key];
    out.push({
      id: `failtwice:${k}`, kind: 'failed-twice', severity: 'bad', sessionKey: s ? run.key : undefined,
      title: `${run.tool} failed ${n} times with the same command`,
      evidence: `${s ? label(s) + ': ' : ''}${run.command.slice(0, 140)}`,
      rule: 'After one failure, read the error and change the approach before retrying the identical command.',
    });
  }

  const counts = new Map<string, number>();
  for (const r of runs) counts.set(r.tool, (counts.get(r.tool) ?? 0) + 1);
  const top = [...counts].sort((a, b) => b[1] - a[1])[0];
  if (top) {
    out.push({
      id: 'toptool', kind: 'top-tool', severity: 'info',
      title: `${top[0]} is the most used tool today`,
      evidence: `${top[1]} of ${runs.length} tool calls since midnight.`,
      rule: top[0] === 'Bash'
        ? 'Prefer dedicated Read, Grep and Edit tools over shell commands where they fit; they are easier to review.'
        : `Check whether ${top[0]} calls can be batched or cached to cut repeat work.`,
    });
  }

  const order = { bad: 0, warn: 1, info: 2 } as const;
  return out.sort((a, b) => order[a.severity] - order[b.severity]);
}
