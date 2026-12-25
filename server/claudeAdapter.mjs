export const MODELS = [
  "opus", "fable", "sonnet", "haiku",
  "gpt-6.1-sol", "gpt-6-astra", "gpt-6-luna",
  "composer-2.5", "grok-4.7-high", "grok-4.7-xhigh",
];

const MODEL_ID = /^[A-Za-z0-9._\-\[\]]+$/;
// The CLI resolves a family alias to that family's newest model, so the list never goes stale.
const CLAUDE_ALIAS = /^(opus|fable|sonnet|haiku)(\[\w+\])?$/;

// Routes by prefix; returns null for an unknown prefix.
export function engineOf(model) {
  if (!model) return "claude";
  if (model.startsWith("claude-") || CLAUDE_ALIAS.test(model)) return "claude";
  if (/^(gpt-|o\d|codex-)/.test(model)) return "codex";
  if (/^(composer|grok|cursor-grok)/.test(model)) return "cursor";
  if (/^gemini-/.test(model)) return "antigravity";
  return null;
}

export function validModel(model) {
  return typeof model === "string" && model.length > 0 && MODEL_ID.test(model) && engineOf(model) !== null;
}

export const SESSION_MODES = ["bypassPermissions", "default", "acceptEdits", "plan", "auto"];

export const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

export function buildSpawnArgs({ model, mode = "default", resume, effort, fast, addDirs = [] } = {}) {
  const extra = addDirs.filter((d) => typeof d === "string" && d.trim());
  return [
    "--output-format", "stream-json", "--verbose", "--input-format", "stream-json",
    "--permission-prompt-tool", "stdio", "--include-partial-messages",
    "--permission-mode", mode,
    ...(mode === "bypassPermissions" ? ["--allow-dangerously-skip-permissions"] : []),
    ...(model ? ["--model", model] : []),
    ...(effort ? ["--effort", effort] : []),
    ...(fast ? ["--settings", JSON.stringify({ fastMode: true })] : []),
    ...(extra.length ? ["--add-dir", ...extra] : []),
    ...(resume ? ["--resume", resume] : []),
  ];
}

export function userMessage(text, images = []) {
  const blocks = [{ type: "text", text }];
  for (const img of images) blocks.push(img);
  return {
    type: "user",
    session_id: "",
    parent_tool_use_id: null,
    message: { role: "user", content: blocks },
  };
}

export function controlRequest(requestId, request) {
  return { type: "control_request", request_id: requestId, request };
}

export function controlResponse(requestId, response) {
  return { type: "control_response", response: { subtype: "success", request_id: requestId, response } };
}

export function permissionResult(allow, input, message) {
  return allow
    ? { behavior: "allow", updatedInput: input }
    : { behavior: "deny", message: message || "The user denied this tool call." };
}

export const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function resultText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter((b) => isObj(b) && b.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join("\n");
}

function convert(rec) {
  switch (rec.type) {
    case "system":
      return rec.subtype === "init"
        ? [{ type: "init", claudeSessionId: rec.session_id, model: rec.model, skills: Array.isArray(rec.skills) ? rec.skills : [], slashCommands: Array.isArray(rec.slash_commands) ? rec.slash_commands : [] }]
        : [];
    case "stream_event": {
      const ev = rec.event;
      if (!isObj(ev)) return [];
      if (ev.type === "message_start") return [{ type: "message_start", messageId: ev.message?.id }];
      if (ev.type === "content_block_delta" && isObj(ev.delta)) {
        if (ev.delta.type === "text_delta") return [{ type: "text_delta", text: ev.delta.text }];
        if (ev.delta.type === "thinking_delta") return [{ type: "thinking_delta", text: ev.delta.thinking }];
      }
      return [];
    }
    case "assistant": {
      const messageId = rec.message?.id;
      const content = Array.isArray(rec.message?.content) ? rec.message.content : [];
      const out = [];
      const model = rec.message?.model;
      if (model && model !== "<synthetic>" && !rec.parent_tool_use_id) out.push({ type: "model", model });
      for (const b of content) {
        if (!isObj(b)) continue;
        if (b.type === "text") out.push({ type: "assistant_text", messageId, text: b.text });
        else if (b.type === "tool_use") out.push({ type: "tool_use", messageId, id: b.id, name: b.name, input: b.input });
        else if (b.type === "thinking") out.push({ type: "thinking", messageId, text: b.thinking });
      }
      const u = rec.message?.usage;
      if (isObj(u)) out.push({ type: "context", parentToolUseId: rec.parent_tool_use_id ?? null, tokens: (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) });
      return out;
    }
    case "user": {
      const content = Array.isArray(rec.message?.content) ? rec.message.content : [];
      return content
        .filter((b) => isObj(b) && b.type === "tool_result")
        .map((b) => ({
          type: "tool_result",
          toolUseId: b.tool_use_id,
          content: resultText(b.content),
          isError: b.is_error === true,
        }));
    }
    case "result":
      return [{
        type: "result",
        subtype: rec.subtype,
        isError: !!rec.is_error,
        text: rec.result ?? null,
        model: rec.model ?? null,
        costUsd: rec.total_cost_usd ?? null,
        total_cost_usd: rec.total_cost_usd ?? null,
        usage: rec.usage ?? null,
        contextWindow: Object.values(isObj(rec.modelUsage) ? rec.modelUsage : {}).find((m) => isObj(m) && m.contextWindow)?.contextWindow ?? null,
        durationMs: rec.duration_ms ?? null,
        numTurns: rec.num_turns ?? null,
        claudeSessionId: rec.session_id ?? null,
      }];
    case "control_request": {
      const req = rec.request;
      if (isObj(req) && req.subtype === "can_use_tool") {
        return [{
          type: "permission_request",
          requestId: rec.request_id,
          toolName: req.tool_name,
          input: req.input ?? {},
          toolUseId: req.tool_use_id ?? null,
        }];
      }
      return [{ type: "control_request", requestId: rec.request_id, subtype: req?.subtype }];
    }
    case "control_cancel_request":
      return [{ type: "permission_cancel", requestId: rec.request_id }];
    default:
      return [];
  }
}

export function parseLine(line) {
  const trimmed = typeof line === "string" ? line.trim() : "";
  if (!trimmed.startsWith("{")) return [];
  let rec;
  try {
    rec = JSON.parse(trimmed);
  } catch {
    return [];
  }
  if (!isObj(rec)) return [];
  const events = convert(rec);
  if ("parent_tool_use_id" in rec) {
    const parentToolUseId = rec.parent_tool_use_id ?? null;
    for (const e of events) e.parentToolUseId = parentToolUseId;
  }
  return events;
}
