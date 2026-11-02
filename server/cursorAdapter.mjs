import path from "node:path";

export const CURSOR_MODELS = ["composer-2.5", "grok-4.7-high", "grok-4.7-xhigh"];

// The prompt is the final argument. bypassPermissions and acceptEdits auto-approve; plan is read-only ask mode.
export function buildCursorArgs({ model, mode = "default", cwd, resume, prompt }) {
  return [
    "-p", "--trust", "--workspace", cwd, "--model", model, "--output-format", "stream-json",
    ...(mode === "bypassPermissions" || mode === "acceptEdits" ? ["--force"] : mode === "plan" ? ["--mode=ask"] : []),
    ...(resume ? ["--resume", resume] : []),
    prompt,
  ];
}

export function cursorCommand() {
  if (process.env.AGENT_WATCH_CURSOR) return [process.env.AGENT_WATCH_CURSOR];
  const base = process.env.LOCALAPPDATA || "";
  return ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(base, "cursor-agent", "agent.ps1")];
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function toolName(key) {
  const base = key.replace(/ToolCall$/, "");
  return base ? base[0].toUpperCase() + base.slice(1) : key;
}

function resultContent(r) {
  if (!isObj(r)) return { content: "", isError: false };
  if (isObj(r.error)) return { content: String(r.error.errorMessage ?? r.error.error ?? JSON.stringify(r.error)), isError: true };
  const ok = r.success ?? r;
  const text = ok?.content ?? ok?.output ?? ok?.stdout;
  return { content: typeof text === "string" ? text : JSON.stringify(ok), isError: false };
}

export function createCursorParser({ model } = {}) {
  return function parse(line) {
    const t = typeof line === "string" ? line.trim() : "";
    if (!t.startsWith("{")) return [];
    let rec;
    try { rec = JSON.parse(t); } catch { return []; }
    if (!isObj(rec)) return [];
    switch (rec.type) {
      case "system":
        return rec.subtype === "init" ? [{ type: "init", claudeSessionId: rec.session_id, model }] : [];
      case "assistant": {
        const blocks = Array.isArray(rec.message?.content) ? rec.message.content : [];
        return blocks.filter((b) => isObj(b) && b.type === "text" && b.text).map((b) => ({ type: "assistant_text", messageId: rec.model_call_id ?? null, text: b.text }));
      }
      case "tool_call": {
        const key = isObj(rec.tool_call) ? Object.keys(rec.tool_call).find((k) => k.endsWith("ToolCall")) : null;
        if (!key) return [];
        const call = rec.tool_call[key];
        if (rec.subtype === "started") return [{ type: "tool_use", messageId: null, id: rec.call_id, name: toolName(key), input: call?.args ?? {} }];
        if (rec.subtype === "completed") return [{ type: "tool_result", toolUseId: rec.call_id, ...resultContent(call?.result) }];
        return [];
      }
      case "result": {
        const u = rec.usage;
        return [{
          type: "result", subtype: rec.is_error ? "error" : "success", isError: !!rec.is_error, text: rec.result ?? null, model,
          costUsd: null, total_cost_usd: null,
          usage: u ? { input_tokens: u.inputTokens ?? 0, output_tokens: u.outputTokens ?? 0, cache_read_input_tokens: u.cacheReadTokens ?? 0, cache_creation_input_tokens: u.cacheWriteTokens ?? 0 } : null,
          durationMs: rec.duration_ms ?? null, claudeSessionId: rec.session_id ?? null,
        }];
      }
      default:
        return [];
    }
  };
}
