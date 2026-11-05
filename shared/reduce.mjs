const MAX_TRAIL = 200;
const STALE_MS = 30 * 60 * 1000;
const emptyTokens = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 });
const tokenValue = (value) => Number.isFinite(value) && value >= 0 ? value : 0;

const clip = (v, n) => String(v ?? "").slice(0, n);
const asText = (v) => (v == null ? "" : typeof v === "string" ? v : JSON.stringify(v));
const push = (arr, item) => {
  arr.push(item);
  if (arr.length > MAX_TRAIL) arr.splice(0, arr.length - MAX_TRAIL);
};

/** A run is a session a script started, known by the prompt the script sends. Every chat app here (MonoCode, Canopy,
 *  Claude Code) writes the same transcript entrypoint, so the prompts are the only reliable mark. A Mono habit carries
 *  <habit_run>; a script that pipes a note in starts with its frontmatter. */
export const RUN_PROMPTS = [/^You are fresh night session \d+/, /^\/loop\b/, /^Scheduled (unattended|daily|weekly|monthly|logon)\b/i, /<habit_run>/, /^---\r?\n/];
// Scripts and evals work in temp folders; nobody chats there.
const TEMP_DIR = /^(\/private)?\/tmp(\/|$)|^\/var\/folders\/|[\\/]AppData[\\/]Local[\\/]Temp[\\/]/i;
export const isRunPrompt = (text) => typeof text === "string" && RUN_PROMPTS.some((r) => r.test(text.trim()));

export const emptyState = () => ({ sessions: {}, updated: new Date(0).toISOString() });

// "task=\"$(cat x)\" MSYSTEM= powershell -File agent.ps1 ..." -> "Ran powershell agent.ps1"
export function plainCommand(command) {
  if (typeof command !== "string" || !command.trim()) return "";
  let c = command.trim().split(/\r?\n/)[0];
  c = c.replace(/^(cd\s+("[^"]*"|'[^']*'|\S+)\s*&&\s*)+/, "");
  c = c.replace(/^(\w+="\$\([^)]*\)"\s*)+/, "");
  c = c.replace(/^(\w+=("([^"\\]|\\.)*"|'[^']*'|\S*)\s*)+/, "");
  const words = c.match(/"[^"]*"|'[^']*'|\S+/g) ?? [];
  const base = (w) => w.replace(/^["']|["']$/g, "").split(/[\\/]/).pop();
  const prog = words[0] ? base(words[0]) : "";
  if (!prog) return "";
  const rest = words.slice(1);
  const sub = rest[0] && /^[a-z][\w-]*$/i.test(rest[0]) ? rest[0] : undefined;
  const target = sub ?? rest.find((w) => !w.startsWith("-") && /[./\\]/.test(w));
  return `Ran ${prog}${target ? ` ${base(target)}` : ""}`;
}

function toolSummary(name, input) {
  const i = input && typeof input === "object" ? input : {};
  switch (name) {
    case "Bash":
      return clip(i.description || plainCommand(i.command) || name, 120);
    case "Read":
    case "Edit":
    case "Write":
    case "MultiEdit":
      return clip(i.file_path ?? i.pattern ?? name, 120);
    case "Glob":
    case "Grep":
      return clip(i.pattern ?? i.file_path ?? name, 120);
    case "Agent":
      return clip(i.description ?? name, 120);
    default:
      return name || "";
  }
}

function parseReason(prompt) {
  const first = String(prompt ?? "").split(/\r?\n/, 1)[0];
  const m = /^\s*reason:\s*(.*)$/i.exec(first);
  return m ? m[1].trim() : null;
}

const lastSegment = (cwd) => String(cwd).split(/[\\/]/).filter(Boolean).pop() ?? null;

function newSession(key, host, sessionId, ts) {
  return {
    key, host, session_id: sessionId, cwd: null, project: null, model: null, tokens: emptyTokens(), git_branch: null,
    tokensByModel: {}, usageMessageIds: [],
    permission_mode: null, source: null, started: ts, last_seen: ts, status: "idle",
    ask: null, ask_at: null, current_tool: null, tool_count: 0, last_message: null,
    subagents: {}, pending_dispatches: [], trail: [], iterations: 0, waiting_reason: null,
    entrypoint: null, transcript_path: null, headless: false, typed: false, ran: false, empty: true,
  };
}

function adoptPending(ses, sub) {
  if (!sub.agent_type || sub.prompt != null) return;
  const idx = ses.pending_dispatches.findIndex((p) => p.agent_type === sub.agent_type);
  if (idx < 0) return;
  const [p] = ses.pending_dispatches.splice(idx, 1);
  sub.prompt = p.prompt;
  sub.description = p.description;
  sub.reason = p.reason;
  sub.parent = p.by ?? ses.key;
}

function ensureSub(ses, ev, ts) {
  let sub = ses.subagents[ev.agent_id];
  if (!sub) {
    sub = {
      agent_id: ev.agent_id, agent_type: ev.agent_type ?? null, parent: ses.key,
      prompt: null, description: null, reason: null, started: ts, last_seen: ts, ended: null,
      status: "working", current_tool: null, tool_count: 0, last_message: null, trail: [], model: null, tokens: emptyTokens(),
      tokensByModel: {}, usageMessageIds: [],
    };
    ses.subagents[ev.agent_id] = sub;
  } else if (!sub.agent_type && ev.agent_type) {
    sub.agent_type = ev.agent_type;
  }
  adoptPending(ses, sub);
  return sub;
}

export function reduce(state, ev) {
  return applyEvent(structuredClone(state), ev);
}

/** Folds many events into one copy of the state. A copy per event makes a long replay quadratic. */
export function reduceAll(state, events) {
  const s = structuredClone(state);
  for (const ev of events) applyEvent(s, ev);
  return s;
}

function applyEvent(s, ev) {
  if (!ev || !ev.session_id) return s;
  const host = ev.host || "unknown";
  const key = `${host}:${ev.session_id}`;
  const ts = ev.ts || s.updated;
  const type = ev.event ?? ev.hook_event_name;
  const newer = !s.sessions[key] || Date.parse(ts) > Date.parse(s.sessions[key].last_seen);
  const ses = (s.sessions[key] ??= newSession(key, host, ev.session_id, ts));

  s.updated = Date.parse(ts) > Date.parse(s.updated) ? ts : s.updated;
  ses.last_seen = Date.parse(ts) > Date.parse(ses.last_seen) ? ts : ses.last_seen;
  if (newer && ses.status === "stale") ses.status = "idle";
  if (ev.cwd) {
    ses.cwd = ev.cwd;
    ses.project = lastSegment(ev.cwd);
  }
  if (ev.permission_mode) ses.permission_mode = ev.permission_mode;
  if (typeof ev.entrypoint === "string" && ev.entrypoint) ses.entrypoint = ev.entrypoint;
  if (typeof ev.transcript_path === "string" && ev.transcript_path && !ev.agent_id) ses.transcript_path ??= ev.transcript_path;

  const put = (arr, item) => push(arr, { ...item, iteration: ses.iterations });

  const previousSub = ses.subagents[ev.agent_id];
  const newerSub = !previousSub || Date.parse(ts) > Date.parse(previousSub.last_seen ?? previousSub.started);
  const sub = ev.agent_id ? ensureSub(ses, ev, ts) : null;
  const target = sub ?? ses;
  if (sub && Date.parse(ts) > Date.parse(sub.last_seen ?? sub.started)) sub.last_seen = ts;
  target.tokens ??= emptyTokens();
  target.tokens.cacheWrite1h ??= 0;
  target.tokensByModel ??= { [target.model ?? "unknown"]: { ...target.tokens } };
  target.usageMessageIds ??= [];
  const duplicateUsage = type === "AssistantText" && ev.message_id && target.usageMessageIds.includes(ev.message_id);
  if (ev.model && !duplicateUsage) target.model = ev.model;
  if (!sub && ev.git_branch) ses.git_branch = ev.git_branch;
  const input = ev.tool_input;

  switch (type) {
    case "SessionStart":
      if (sub) {
        put(sub.trail, { ts, kind: "start", text: clip(ev.source ?? "start", 160), agent_id: sub.agent_id });
        break;
      }
      if (newer) ses.status = "idle";
      ses.started = ts;
      if (ev.source) ses.source = ev.source;
      put(ses.trail, { ts, kind: "start", text: clip(ev.source ?? "start", 160) });
      break;
    case "UserPromptSubmit":
      if (sub) {
        put(sub.trail, { ts, kind: "ask", text: clip(ev.prompt, 300), agent_id: sub.agent_id });
        break;
      }
      ses.iterations += 1;
      if (newer) {
        ses.status = "working";
        ses.waiting_reason = null;
      }
      if (isRunPrompt(ev.prompt)) ses.ran = true;
      // Tags and the summary a compacted chat resumes with come from the app, not a person.
      else if (!/^(<|This session is being continued from a previous conversation)/.test(String(ev.prompt ?? "").trimStart())) ses.typed = true;
      if (String(ev.prompt ?? "").trimStart().startsWith("<")) {
        put(ses.trail, { ts, kind: "ask", text: "Continuing" });
        break;
      }
      ses.ask = clip(ev.prompt, 300);
      ses.ask_at = ts;
      put(ses.trail, { ts, kind: "ask", text: ses.ask });
      break;
    case "PreToolUse": {
      if (sub && newerSub && sub.status !== "done") sub.status = "working";
      if (!sub && newer && ses.status !== "ended") {
        ses.status = "working";
        ses.waiting_reason = null;
      }
      const summary = toolSummary(ev.tool_name, input);
      const command = ev.tool_name === "Bash" && typeof input?.command === "string" ? clip(input.command.trim().split("\n")[0].trim(), 300) : null;
      target.current_tool = { name: ev.tool_name, summary, command, tool_use_id: ev.tool_use_id ?? null, since: ts };
      target.tool_count += 1;
      const entry = { ts, kind: "tool", text: summary, tool_name: ev.tool_name, tool_use_id: ev.tool_use_id };
      if (sub) entry.agent_id = sub.agent_id;
      put(target.trail, entry);
      if (ev.tool_name === "Agent") {
        const prompt = input && typeof input === "object" ? input.prompt : null;
        const d = {
          ts, kind: "dispatch", text: clip(prompt, 500), tool_name: "Agent", tool_use_id: ev.tool_use_id,
        };
        if (sub) d.agent_id = sub.agent_id;
        put(target.trail, d);
        ses.pending_dispatches.push({
          tool_use_id: ev.tool_use_id ?? null,
          agent_type: input?.subagent_type ?? null,
          prompt: clip(prompt, 500),
          description: input?.description ?? null,
          reason: parseReason(prompt),
          by: sub ? sub.agent_id : null,
        });
      }
      break;
    }
    case "PostToolUse": {
      target.current_tool = null;
      const entry = {
        ts, kind: "tool_done", text: clip(asText(ev.tool_response), 160),
        tool_name: ev.tool_name, tool_use_id: ev.tool_use_id,
      };
      if (sub) entry.agent_id = sub.agent_id;
      put(target.trail, entry);
      break;
    }
    case "SubagentStart":
      if (sub) {
        if (newerSub) sub.status = "working";
        put(sub.trail, { ts, kind: "start", text: sub.agent_type ?? "", agent_id: sub.agent_id });
        put(ses.trail, { ts, kind: "start", text: sub.agent_type ?? "", agent_id: sub.agent_id });
      }
      break;
    case "SubagentStop":
      if (sub) {
        if (newerSub) sub.status = "done";
        sub.ended = ts;
        sub.current_tool = null;
        sub.last_message = clip(ev.last_assistant_message, 500);
        put(sub.trail, { ts, kind: "end", text: sub.last_message, agent_id: sub.agent_id });
        put(ses.trail, { ts, kind: "end", text: sub.last_message, agent_id: sub.agent_id });
      }
      break;
    case "Stop":
      if (sub) {
        sub.last_message = clip(ev.last_assistant_message, 500);
        put(sub.trail, { ts, kind: "message", text: sub.last_message, agent_id: sub.agent_id });
        break;
      }
      // A Stop stamped in the same millisecond as the turn's last event still ends a working turn.
      if ((newer || (ses.status === "working" && ts === ses.last_seen)) && ses.status !== "waiting") ses.status = "idle";
      ses.current_tool = null;
      ses.last_message = clip(ev.last_assistant_message, 500);
      put(ses.trail, { ts, kind: "message", text: ses.last_message });
      break;
    case "AssistantText": {
      if (ev.usage && !duplicateUsage) {
        const usage = ev.usage;
        const cacheWrite1h = tokenValue(usage.cache_creation?.ephemeral_1h_input_tokens);
        const tokens = {
          input: tokenValue(usage.input_tokens),
          output: tokenValue(usage.output_tokens),
          cacheRead: tokenValue(usage.cache_read_input_tokens),
          cacheWrite: usage.cache_creation?.ephemeral_5m_input_tokens != null
            ? tokenValue(usage.cache_creation.ephemeral_5m_input_tokens)
            : Math.max(0, tokenValue(usage.cache_creation_input_tokens) - cacheWrite1h),
          cacheWrite1h,
        };
        const model = target.model ?? "unknown";
        if (!Object.hasOwn(target.tokensByModel, model)) target.tokensByModel = { ...target.tokensByModel, [model]: emptyTokens() };
        for (const [field, value] of Object.entries(tokens)) {
          target.tokens[field] += value;
          target.tokensByModel[model][field] += value;
        }
        if (ev.message_id) target.usageMessageIds.push(ev.message_id);
      }
      if (!ev.text) break;
      const entry = { ts, kind: "say", text: clip(ev.text, 500) };
      if (sub) entry.agent_id = sub.agent_id;
      put(target.trail, entry);
      break;
    }
    case "Notification": {
      const entry = { ts, kind: "message", text: clip(ev.message, 300) };
      if (sub) {
        if (newerSub && sub.status !== "done") sub.status = "waiting";
        entry.agent_id = sub.agent_id;
        put(sub.trail, entry);
        break;
      }
      if (newer && ses.status !== "ended") {
        ses.status = "waiting";
        ses.waiting_reason = entry.text;
      }
      put(ses.trail, entry);
      break;
    }
    case "SessionEnd":
      if (sub) {
        put(sub.trail, { ts, kind: "end", text: clip(ev.reason ?? "", 160), agent_id: sub.agent_id });
        break;
      }
      if (newer) {
        ses.status = "ended";
        ses.waiting_reason = null;
      }
      ses.current_tool = null;
      put(ses.trail, { ts, kind: "end", text: clip(ev.reason ?? "", 160) });
      break;
  }
  // Listed only once someone typed in it.
  ses.headless = TEMP_DIR.test(ses.cwd ?? "") || (ses.ran && !ses.typed);
  ses.empty = !ses.ask && !ses.last_message && !ses.tool_count && !Object.keys(ses.subagents).length
    && !ses.trail.some((t) => t.kind === "say" || t.kind === "ask");
  return s;
}

// Returns the same object when nothing changed, otherwise a new one.
export function markStale(state, nowIso) {
  const now = Date.parse(nowIso);
  let next = null;
  for (const [k, ses] of Object.entries(state.sessions)) {
    const last = Math.max(...[ses, ...Object.values(ses.subagents ?? {})].flatMap(worker =>
      [worker.last_seen, worker.started, ...(worker.trail ?? []).map(entry => entry.ts)]
        .map(ts => Date.parse(ts)).filter(Number.isFinite)));
    if (ses.status === "working" && now - last > STALE_MS) {
      next ??= structuredClone(state);
      next.sessions[k].status = "stale";
    }
  }
  if (next) next.updated = nowIso;
  return next ?? state;
}
