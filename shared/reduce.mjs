export const MAX_TRAIL = 200;
// Message ids kept per owner to skip usage posted twice; repeats arrive close together.
const MAX_USAGE_IDS = 500;
const STALE_MS = 30 * 60 * 1000;
const emptyTokens = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 });
const tokenValue = (value) => Number.isFinite(value) && value >= 0 ? value : 0;

const clip = (v, n) => String(v ?? "").slice(0, n);
const asText = (v) => (v == null ? "" : typeof v === "string" ? v : JSON.stringify(v));
const push = (arr, item, max = MAX_TRAIL) => {
  arr.push(item);
  if (arr.length > max) arr.splice(0, arr.length - max);
};

/** A run is a session a script started, known by the prompt the script sends. Every chat app here (MonoCode, Canopy,
 *  Claude Code) writes the same transcript entrypoint, so the prompts are the only reliable mark. A Mono habit carries
 *  <habit_run>; a Canopy habit (and any wakeup it schedules) ends with the NOTHING_TO_REPORT line from automations.mjs;
 *  a script that pipes a note in starts with frontmatter whose first key is node_id; Codex writes its memories in a "Memory Writing Agent" session. */
export const RUN_PROMPTS = [/^You are fresh night session \d+/, /^\/loop\b/, /^Scheduled (unattended|daily|weekly|monthly|logon)\b/i, /<habit_run>/, /NOTHING_TO_REPORT\.?$/, /^---\r?\nnode_id:/, /^## Memory Writing Agent: Phase \d/];
// Scripts and evals work in temp folders. A temp folder only backs up other evidence: a chat someone typed in stays a chat.
const TEMP_DIR = /^(\/private)?\/tmp(\/|$)|^(\/private)?\/var\/folders\/|[\\/]AppData[\\/]Local[\\/]Temp([\\/]|$)/i;
export const isRunPrompt = (text) => typeof text === "string" && RUN_PROMPTS.some((r) => r.test(text.trim()));
// Tags Claude Code wraps around prompts it sends itself. A person's prompt can still start with "<".
const APP_TAG = /^<(task-notification|command-|local-command|system-reminder|bash-|user-prompt-submit-hook)/;
export const isAppPrompt = (text) => APP_TAG.test(String(text ?? "").trimStart());
const COMPACT_SUMMARY = /^This session is being continued from a previous conversation/;
// Claude Code sends `model` with SessionStart only in an interactive session, so a start without it is a print-mode
// (`claude -p`) or SDK run. Remote Control sessions are typed from the phone or Duet, so they stay chats.
const REMOTE = /[\\/]remote-control[\\/]/;
// A background run that failed, stalled, waits on you, or ended on a NEEDS JOSH or HARNESS PROBLEM line stays in Recents.
const MARK = /^(NEEDS JOSH|HARNESS PROBLEM):.*$/m;
const needsYou = (ses) => !!ses.flag || ses.status === "waiting" || ses.status === "stale";
const headlessOf = (ses) => (!ses.typed && (TEMP_DIR.test(ses.cwd ?? "") || ses.ran)) || (ses.print && !REMOTE.test(ses.transcript_path ?? "") && !needsYou(ses));
const PERMISSION = "permission_prompt";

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
    case "PowerShell":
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
    case "Task":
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
    subagents: {}, pending_dispatches: [], trail: [], iterations: 0, waiting_reason: null, waiting_type: null, waiting_tool: null,
    entrypoint: null, transcript_path: null, headless: false, typed: false, ran: false, print: false, flag: null, empty: true,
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

const keyOf = (ev) => `${ev.host || "unknown"}:${ev.session_id}`;

export function reduce(state, ev) {
  return reduceAll(state, [ev]);
}

/** Folds events into a new state that copies only the sessions they touch and shares the rest with the input. */
export function reduceAll(state, events, { maxTrail = MAX_TRAIL } = {}) {
  const s = { ...state, sessions: { ...state.sessions } };
  const copied = new Set();
  for (const ev of events) {
    const key = ev?.session_id && !badId(ev.session_id) ? keyOf(ev) : null;
    if (key && !copied.has(key)) {
      copied.add(key);
      if (s.sessions[key]) s.sessions[key] = structuredClone(s.sessions[key]);
    }
    applyEvent(s, ev, maxTrail);
  }
  return s;
}

const RESERVED_IDS = new Set(["__proto__", "constructor", "prototype"]);
/** True when an id from event data is not a plain string key; such events never reach a keyed map. */
export const badId = (id) => id !== undefined && id !== null && (typeof id !== "string" || RESERVED_IDS.has(id));

function applyEvent(s, ev, maxTrail) {
  if (!ev || !ev.session_id || badId(ev.session_id) || badId(ev.agent_id)) return s;
  const host = ev.host || "unknown";
  const key = keyOf(ev);
  const ts = ev.ts || s.updated;
  const type = ev.event ?? ev.hook_event_name;
  const newer = !s.sessions[key] || Date.parse(ts) > Date.parse(s.sessions[key].last_seen);
  // The server stamps hooks on arrival, so two can share a millisecond. same: stamped at the session's latest time.
  const same = !newer && Date.parse(ts) === Date.parse(s.sessions[key].last_seen);
  const ses = (s.sessions[key] ??= newSession(key, host, ev.session_id, ts));
  const wasHeadless = headlessOf(ses);

  s.updated = Date.parse(ts) > Date.parse(s.updated) ? ts : s.updated;
  ses.last_seen = Date.parse(ts) > Date.parse(ses.last_seen) ? ts : ses.last_seen;
  if (newer && ses.status === "stale") ses.status = "idle";
  // A worker's folder is its own; it names the chat's folder only until the chat sends one.
  if (ev.cwd && (!ev.agent_id || !ses.cwd)) {
    ses.cwd = ev.cwd;
    ses.project = lastSegment(ev.cwd);
  }
  if (ev.permission_mode) ses.permission_mode = ev.permission_mode;
  if (typeof ev.entrypoint === "string" && ev.entrypoint) ses.entrypoint = ev.entrypoint;
  if (typeof ev.transcript_path === "string" && ev.transcript_path && !ev.agent_id) ses.transcript_path ??= ev.transcript_path;

  const put = (arr, item) => push(arr, { ...item, iteration: ses.iterations }, maxTrail);

  const previousSub = ses.subagents[ev.agent_id];
  const newerSub = !previousSub || Date.parse(ts) > Date.parse(previousSub.last_seen ?? previousSub.started);
  const latestSub = !previousSub || Date.parse(ts) >= Date.parse(previousSub.last_seen ?? previousSub.started);
  const sub = ev.agent_id ? ensureSub(ses, ev, ts) : null;
  const target = sub ?? ses;
  if (sub && Date.parse(ts) > Date.parse(sub.last_seen ?? sub.started)) sub.last_seen = ts;
  target.tokens ??= emptyTokens();
  target.tokens.cacheWrite1h ??= 0;
  target.tokensByModel ??= { [target.model ?? "unknown"]: { ...target.tokens } };
  target.usageMessageIds ??= [];
  const duplicateUsage = type === "AssistantText" && ev.message_id && target.usageMessageIds.includes(ev.message_id);
  // A late, older event never overwrites the model a newer one set.
  if (ev.model && !duplicateUsage && !(Date.parse(ts) < Date.parse(target.model_at))) { target.model = ev.model; target.model_at = ts; }
  if (!sub && ev.git_branch) ses.git_branch = ev.git_branch;
  const input = ev.tool_input;

  switch (type) {
    case "SessionStart":
      if (sub) {
        put(sub.trail, { ts, kind: "start", text: clip(ev.source ?? "start", 160), agent_id: sub.agent_id });
        break;
      }
      // A compaction restarts the session mid-turn; it neither ends the turn nor restarts the chat's clock.
      if (newer && ev.source !== "compact") ses.status = "idle";
      if (Date.parse(ts) < Date.parse(ses.started)) ses.started = ts;
      if (ev.source) ses.source = ev.source;
      if (ev.source === "startup") ses.print = !("model" in ev);
      else if ("model" in ev) ses.print = false;
      put(ses.trail, { ts, kind: "start", text: clip(ev.source ?? "start", 160) });
      break;
    case "UserPromptSubmit":
      if (sub) {
        put(sub.trail, { ts, kind: "ask", text: clip(ev.prompt, 300), agent_id: sub.agent_id });
        break;
      }
      ses.iterations += 1;
      // A prompt in the same millisecond as its SessionStart (a scripted run) still starts the turn.
      if (newer || (same && ses.trail.at(-1)?.kind === "start" && !ses.trail.at(-1).agent_id)) {
        ses.status = "working";
        ses.waiting_reason = null;
        ses.waiting_type = null;
      }
      if (isRunPrompt(ev.prompt)) ses.ran = true;
      // Tags and the summary a compacted chat resumes with come from the app, not a person.
      else if (!isAppPrompt(ev.prompt) && !COMPACT_SUMMARY.test(String(ev.prompt ?? "").trimStart())) ses.typed = true;
      if (isAppPrompt(ev.prompt)) {
        put(ses.trail, { ts, kind: "ask", text: "Continuing" });
        break;
      }
      ses.ask = clip(ev.prompt, 300);
      ses.ask_at = ts;
      put(ses.trail, { ts, kind: "ask", text: ses.ask });
      break;
    case "PreToolUse": {
      // A worker marked done because it went quiet has no stop time, and comes back when it runs a tool.
      if (sub && newerSub && !sub.ended) sub.status = "working";
      if (!sub && newer && ses.status !== "ended") {
        ses.status = "working";
        ses.waiting_reason = null;
        ses.waiting_type = null;
      }
      const summary = toolSummary(ev.tool_name, input);
      const command = (ev.tool_name === "Bash" || ev.tool_name === "PowerShell") && typeof input?.command === "string" ? clip(input.command.trim().split("\n")[0].trim(), 300) : null;
      target.current_tool = { name: ev.tool_name, summary, command, tool_use_id: ev.tool_use_id ?? null, since: ts };
      target.tool_count += 1;
      const entry = { ts, kind: "tool", text: summary, tool_name: ev.tool_name, tool_use_id: ev.tool_use_id };
      if (sub) entry.agent_id = sub.agent_id;
      put(target.trail, entry);
      if (ev.tool_name === "Agent" || ev.tool_name === "Task") {
        const prompt = input && typeof input === "object" ? input.prompt : null;
        const d = {
          ts, kind: "dispatch", text: clip(prompt, 500), tool_name: "Agent", tool_use_id: ev.tool_use_id,
        };
        if (sub) d.agent_id = sub.agent_id;
        put(target.trail, d);
        push(ses.pending_dispatches, {
          tool_use_id: ev.tool_use_id ?? null,
          // With no type the Agent tool runs general-purpose, and the worker's SubagentStart says so.
          agent_type: input?.subagent_type || "general-purpose",
          prompt: clip(prompt, 500),
          description: input?.description ?? null,
          reason: parseReason(prompt),
          by: sub ? sub.agent_id : null,
        }, 50);
      }
      break;
    }
    case "PostToolUse": {
      // Tools run in parallel; only the call that finished clears the one shown.
      if (!ev.tool_use_id || !target.current_tool?.tool_use_id || target.current_tool.tool_use_id === ev.tool_use_id) target.current_tool = null;
      // The tool that asked for permission finished, so it was approved. A parallel tool finishing says nothing.
      if (!sub && newer && ses.status === "waiting" && ses.waiting_type === PERMISSION
        && (!ses.waiting_tool || !ev.tool_use_id || ses.waiting_tool === ev.tool_use_id)) {
        ses.status = "working";
        ses.waiting_reason = null;
        ses.waiting_type = null;
      }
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
        // A stop replayed after the worker's later events does not end it.
        if (latestSub) {
          sub.status = "done";
          sub.ended = ts;
          sub.current_tool = null;
        }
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
      // A permission wait ends with the turn; an idle prompt still wants an answer.
      if ((newer || same) && (ses.status === "working" || (ses.status === "waiting" && ses.waiting_type === PERMISSION))) {
        ses.status = "idle";
        ses.waiting_reason = null;
        ses.waiting_type = null;
      }
      ses.current_tool = null;
      ses.last_message = clip(ev.last_assistant_message, 500);
      put(ses.trail, { ts, kind: "message", text: ses.last_message });
      ses.flag = clip(MARK.exec(ev.last_assistant_message ?? "")?.[0], 200) || ses.flag;
      break;
    case "StopFailure":
      if (!sub) ses.flag = clip(`Failed: ${ev.error ?? "the turn ended on an error"}`, 200);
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
        if (ev.message_id) push(target.usageMessageIds, ev.message_id, MAX_USAGE_IDS);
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
        if (newerSub && !sub.ended) sub.status = "waiting";
        entry.agent_id = sub.agent_id;
        put(sub.trail, entry);
        break;
      }
      if ((newer || (same && ses.status === "working")) && ses.status !== "ended") {
        ses.status = "waiting";
        ses.waiting_reason = entry.text;
        ses.waiting_type = ev.notification_type ?? (/needs your permission/i.test(entry.text) ? PERMISSION : null);
        // PreToolUse fires before the permission check, so the latest tool is the one asking.
        ses.waiting_tool = ses.current_tool?.tool_use_id ?? null;
      }
      put(ses.trail, entry);
      break;
    }
    case "SessionEnd":
      if (sub) {
        put(sub.trail, { ts, kind: "end", text: clip(ev.reason ?? "", 160), agent_id: sub.agent_id });
        break;
      }
      if (newer || same) {
        ses.status = "ended";
        ses.waiting_reason = null;
        ses.waiting_type = null;
        // Workers stop with their chat.
        // A worker the quiet timeout marked done has no stop time yet, and a late event would revive it.
        for (const w of Object.values(ses.subagents)) {
          if (w.status === "done" && w.ended) continue;
          w.status = "done";
          w.ended = ts;
          w.current_tool = null;
        }
      }
      ses.current_tool = null;
      put(ses.trail, { ts, kind: "end", text: clip(ev.reason ?? "", 160) });
      break;
  }
  // Listed only once someone typed in it. Set only when this event changes the evidence, so a value the server
  // corrected (server/headless.mjs) survives the live events the browser folds in.
  // Claude Code stamps entrypoint "cli" on an interactive terminal; a model-less startup that later shows it was resumed, not scripted.
  if (ses.print && ses.typed && ses.entrypoint === "cli") ses.print = false;
  const isHeadless = headlessOf(ses);
  if (isHeadless !== wasHeadless) ses.headless = isHeadless;
  ses.empty = !ses.ask && !ses.last_message && !ses.tool_count && !Object.keys(ses.subagents).length
    && !ses.trail.some((t) => t.kind === "say" || t.kind === "ask");
  return s;
}

const lastActivity = (worker) => Math.max(...[worker.last_seen, worker.started, ...(worker.trail ?? []).map(entry => entry.ts)]
  .map(ts => Date.parse(ts)).filter(Number.isFinite));

// Returns the same object when nothing changed, otherwise a new one that copies only the changed sessions.
export function markStale(state, nowIso) {
  const now = Date.parse(nowIso);
  let next = null;
  for (const [k, ses] of Object.entries(state.sessions)) {
    const workers = Object.entries(ses.subagents ?? {});
    const staleChat = ses.status === "working" && now - Math.max(lastActivity(ses), ...workers.map(([, w]) => lastActivity(w))) > STALE_MS;
    // An interrupted worker never sends SubagentStop.
    const quiet = workers.filter(([, w]) => w.status === "working" && now - lastActivity(w) > STALE_MS);
    if (!staleChat && !quiet.length) continue;
    next ??= { ...state, sessions: { ...state.sessions } };
    const copy = { ...ses, subagents: { ...ses.subagents } };
    if (staleChat) { copy.status = "stale"; copy.headless = copy.headless && headlessOf(copy); }
    for (const [id, w] of quiet) copy.subagents[id] = { ...w, status: "done", current_tool: null };
    next.sessions[k] = copy;
  }
  if (next) next.updated = nowIso;
  return next ?? state;
}
