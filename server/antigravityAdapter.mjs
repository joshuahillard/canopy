import { isObj } from "./claudeAdapter.mjs";
import { platform, envVar } from "./platform.mjs";

// The prompt goes on stdin; -p would swallow the next argument. Only bypassPermissions skips the permission checks.
// With no mode flag agy runs commands unasked, so "Ask me" (default) denies edits and commands instead: headless agy cannot ask.
const MODE_FLAGS = {
  default: ["--mode", "accept-edits", "--settings", JSON.stringify({ permissions: { deny: ["command(*)", "write_file(*)"] } })],
  bypassPermissions: ["--dangerously-skip-permissions"],
  acceptEdits: ["--mode", "accept-edits"],
  auto: ["--mode", "auto"],
  plan: ["--mode", "plan"],
};

export function buildAntigravityArgs({ model, mode = "default", resume, addDirs = [] }) {
  return [
    "--output-format", "stream-json", "--model", model,
    ...(MODE_FLAGS[mode] ?? MODE_FLAGS.default),
    ...(resume ? ["--conversation", resume] : []),
    ...addDirs.filter((d) => typeof d === "string" && d.trim()).flatMap((d) => ["--add-dir", d]),
  ];
}

export function antigravityCommand() {
  if (envVar("ANTIGRAVITY")) return [envVar("ANTIGRAVITY")];
  return [platform.agyPath() ?? "agy"];
}

const firstLine = (s) => String(s ?? "").split("\n")[0].trim();

export function createAntigravityParser({ model } = {}) {
  const texts = new Map(); // step_index -> buffered agent_response text
  let convo = null;
  let usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
  let sawUsage = false;
  let lastContext = null;
  let blocked = false;

  const flush = (idx) => {
    const text = texts.get(idx)?.trimEnd();
    texts.delete(idx);
    return text ? [{ type: "assistant_text", messageId: `${convo}:${idx}`, text }] : [];
  };

  function parse(line) {
    const t = typeof line === "string" ? line.trim() : "";
    if (!t.startsWith("{")) return [];
    let rec;
    try { rec = JSON.parse(t); } catch { return []; }
    if (!isObj(rec)) return [];
    if (rec.event === "init") {
      convo = rec.conversation_id || null;
      return [{ type: "init", claudeSessionId: convo, model: rec.init?.model ?? model }];
    }
    if (rec.event === "step_update" && isObj(rec.step_update)) {
      const s = rec.step_update;
      convo ??= s.conversation_id || null;
      const u = s.usage;
      if (isObj(u)) {
        sawUsage = true;
        usage.input_tokens += u.input_tokens ?? 0;
        usage.output_tokens += u.output_tokens ?? 0;
        usage.cache_read_input_tokens += u.cache_read_tokens ?? 0;
        lastContext = (u.input_tokens ?? 0) + (u.cache_read_tokens ?? 0);
      }
      if (s.step_type === "agent_response") {
        if (s.text_delta) texts.set(s.step_index, (texts.get(s.step_index) ?? "") + s.text_delta);
        return s.state === "ACTIVE" ? [] : flush(s.step_index);
      }
      if (s.step_type === "tool") {
        const info = isObj(s.tool_info) ? s.tool_info : {};
        const id = `${convo}:${s.step_index}`;
        if (s.state === "ACTIVE") return [{ type: "tool_use", messageId: null, id, name: info.name ?? s.tool_name ?? "tool", input: info.parameters ?? {} }];
        if (s.state === "ERROR" && /permission check failed/i.test(info.error?.message ?? "")) blocked = true;
        if (s.state === "ERROR") return [{ type: "tool_result", toolUseId: id, content: firstLine(info.error?.message) || "Tool failed", isError: true }];
        if (s.state === "DONE") return [{ type: "tool_result", toolUseId: id, content: typeof info.output === "string" ? info.output : "", isError: false }];
      }
      return [];
    }
    if (rec.event === "result" && isObj(rec.result)) {
      const r = rec.result;
      const out = parse.flush();
      if (blocked || r.denied_actions?.length) out.push({ type: "assistant_text", messageId: `${convo}:denied`, text: "This chat's permission mode blocked an action, and Gemini cannot stop to ask. Accept edits allows file edits. Full access allows edits and commands." });
      const isError = r.status === "ERROR";
      out.push({
        type: "result", subtype: isError ? "error" : "success", isError, model,
        text: isError ? firstLine(r.error).replace(/\s*\(--model [^)]*\)/, "") || "Antigravity failed" : r.response?.trimEnd() || null,
        costUsd: null, total_cost_usd: null,
        usage: sawUsage ? usage : null,
        contextTokens: lastContext,
        durationMs: typeof r.duration_seconds === "number" ? Math.round(r.duration_seconds * 1000) : null,
        claudeSessionId: r.conversation_id || null,
      });
      return out;
    }
    return [];
  }
  // Text still buffered when a run is stopped or dies before its step ends.
  parse.flush = () => [...texts.keys()].flatMap(flush);
  return parse;
}
