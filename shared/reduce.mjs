const MAX_TRAIL = 200;
const STALE_MS = 30 * 60 * 1000;
const emptyTokens = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });

const clip = (v, n) => String(v ?? "").slice(0, n);
const asText = (v) => (v == null ? "" : typeof v === "string" ? v : JSON.stringify(v));
const push = (arr, item) => {
  arr.push(item);
  if (arr.length > MAX_TRAIL) arr.splice(0, arr.length - MAX_TRAIL);
};

export const emptyState = () => ({ sessions: {}, updated: new Date(0).toISOString() });

function toolSummary(name, input) {
  const i = input && typeof input === "object" ? input : {};
  switch (name) {
    case "Bash":
      return clip(i.command ?? name, 120);
    case "Read":
    case "Edit":
    case "Write":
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
    permission_mode: null, source: null, started: ts, last_seen: ts, status: "idle",
    ask: null, ask_at: null, current_tool: null, tool_count: 0, last_message: null,
    subagents: {}, pending_dispatches: [], trail: [], iterations: 0, waiting_reason: null,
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
      prompt: null, description: null, reason: null, started: ts, ended: null,
      status: "working", current_tool: null, tool_count: 0, last_message: null, trail: [], model: null, tokens: emptyTokens(),
    };
    ses.subagents[ev.agent_id] = sub;
  } else if (!sub.agent_type && ev.agent_type) {
    sub.agent_type = ev.agent_type;
  }
  adoptPending(ses, sub);
  return sub;
}

export function reduce(state, ev) {
  const s = structuredClone(state);
  if (!ev || !ev.session_id) return s;
  const host = ev.host || "unknown";
  const key = `${host}:${ev.session_id}`;
  const ts = ev.ts || s.updated;
  const type = ev.event ?? ev.hook_event_name;
  const ses = (s.sessions[key] ??= newSession(key, host, ev.session_id, ts));

  s.updated = ts;
  ses.last_seen = ts;
  if (ses.status === "stale") ses.status = "idle";
  if (ev.cwd) {
    ses.cwd = ev.cwd;
    ses.project = lastSegment(ev.cwd);
  }
  if (ev.permission_mode) ses.permission_mode = ev.permission_mode;

  const put = (arr, item) => push(arr, { ...item, iteration: ses.iterations });

  const sub = ev.agent_id ? ensureSub(ses, ev, ts) : null;
  const target = sub ?? ses;
  target.tokens ??= emptyTokens();
  if (ev.model) target.model = ev.model;
  if (!sub && ev.git_branch) ses.git_branch = ev.git_branch;
  const input = ev.tool_input;

  switch (type) {
    case "SessionStart":
      if (sub) {
        put(sub.trail, { ts, kind: "start", text: clip(ev.source ?? "start", 160), agent_id: sub.agent_id });
        break;
      }
      ses.status = "idle";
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
      ses.status = "working";
      ses.waiting_reason = null;
      if (String(ev.prompt ?? "").trimStart().startsWith("<")) {
        put(ses.trail, { ts, kind: "ask", text: "Continuing" });
        break;
      }
      ses.ask = clip(ev.prompt, 300);
      ses.ask_at = ts;
      put(ses.trail, { ts, kind: "ask", text: ses.ask });
      break;
    case "PreToolUse": {
      if (sub && sub.status !== "done") sub.status = "working";
      if (!sub && ses.status !== "ended") {
        ses.status = "working";
        ses.waiting_reason = null;
      }
      const summary = toolSummary(ev.tool_name, input);
      target.current_tool = { name: ev.tool_name, summary, tool_use_id: ev.tool_use_id ?? null, since: ts };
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
        sub.status = "working";
        put(sub.trail, { ts, kind: "start", text: sub.agent_type ?? "", agent_id: sub.agent_id });
        put(ses.trail, { ts, kind: "start", text: sub.agent_type ?? "", agent_id: sub.agent_id });
      }
      break;
    case "SubagentStop":
      if (sub) {
        sub.status = "done";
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
      ses.status = "idle";
      ses.waiting_reason = null;
      ses.current_tool = null;
      ses.last_message = clip(ev.last_assistant_message, 500);
      put(ses.trail, { ts, kind: "message", text: ses.last_message });
      break;
    case "AssistantText": {
      for (const [field, key] of Object.entries({ input: "input_tokens", output: "output_tokens", cacheRead: "cache_read_input_tokens", cacheWrite: "cache_creation_input_tokens" })) {
        const value = ev.usage?.[key];
        if (Number.isFinite(value) && value >= 0) target.tokens[field] += value;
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
        if (sub.status !== "done") sub.status = "waiting";
        entry.agent_id = sub.agent_id;
        put(sub.trail, entry);
        break;
      }
      if (ses.status !== "ended") {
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
      ses.status = "ended";
      ses.current_tool = null;
      put(ses.trail, { ts, kind: "end", text: clip(ev.reason ?? "", 160) });
      break;
  }
  return s;
}

// Returns the same object when nothing changed, otherwise a new one.
export function markStale(state, nowIso) {
  const now = Date.parse(nowIso);
  let next = null;
  for (const [k, ses] of Object.entries(state.sessions)) {
    if (ses.status === "working" && now - Date.parse(ses.last_seen) > STALE_MS) {
      next ??= structuredClone(state);
      next.sessions[k].status = "stale";
    }
  }
  if (next) next.updated = nowIso;
  return next ?? state;
}
