import { envVar } from "./platform.mjs";
import fs from "node:fs";
import path from "node:path";

export const CODEX_MODELS = ["gpt-6.1-sol", "gpt-6-astra", "gpt-6-luna"];

const SANDBOX = { bypassPermissions: ["--dangerously-bypass-approvals-and-sandbox"], plan: ["-s", "read-only"] };

// The prompt goes on stdin. A resumed turn takes the thread id as a positional argument.
export function buildCodexArgs({ model, mode = "default", cwd, resume }) {
  if (resume && !/^\w[\w.-]*$/.test(String(resume))) throw new Error("bad resume id");
  return [
    "exec", ...(resume ? ["resume", resume] : []), "--json", "-m", model, "--skip-git-repo-check",
    ...(resume ? [] : ["-C", cwd]),
    ...(SANDBOX[mode] || ["-s", "workspace-write"]),
  ];
}

// The Windows npm shim is a .cmd that Node refuses to spawn directly; run its JS entry with node instead.
export function codexCommand() {
  if (envVar("CODEX")) return [envVar("CODEX")];
  if (process.platform !== "win32") return ["codex"];
  for (const d of (process.env.PATH || "").split(path.delimiter)) {
    const js = path.join(d, "node_modules", "@openai", "codex", "bin", "codex.js");
    if (fs.existsSync(path.join(d, "codex.cmd")) && fs.existsSync(js)) return [process.execPath, js];
  }
  return ["codex"];
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

export function createCodexParser({ model } = {}) {
  let lastText = null;
  const started = new Set();
  const toolEvents = (item, done) => {
    const out = [];
    const isCmd = item.type === "command_execution";
    if (!started.has(item.id)) {
      started.add(item.id);
      out.push({ type: "tool_use", messageId: null, id: item.id, name: isCmd ? "Bash" : item.type, input: isCmd ? { command: item.command } : (item.changes ?? item.arguments ?? {}) });
    }
    if (done) {
      const failed = item.status === "failed" || (typeof item.exit_code === "number" && item.exit_code !== 0);
      out.push({ type: "tool_result", toolUseId: item.id, content: String(item.aggregated_output ?? item.output ?? item.status ?? ""), isError: failed });
    }
    return out;
  };
  return function parse(line) {
    const t = typeof line === "string" ? line.trim() : "";
    if (!t.startsWith("{")) return [];
    let rec;
    try { rec = JSON.parse(t); } catch { return []; }
    if (!isObj(rec)) return [];
    const item = rec.item;
    switch (rec.type) {
      case "thread.started":
        return [{ type: "init", claudeSessionId: rec.thread_id, model }];
      case "item.started":
        return isObj(item) && item.type !== "agent_message" && item.type !== "reasoning" ? toolEvents(item, false) : [];
      case "item.completed":
        if (!isObj(item)) return [];
        if (item.type === "agent_message") {
          lastText = item.text;
          return [{ type: "assistant_text", messageId: item.id, text: item.text }];
        }
        return item.type === "reasoning" ? [] : toolEvents(item, true);
      case "turn.completed": {
        const u = rec.usage || {};
        const cached = u.cached_input_tokens ?? 0;
        return [{
          type: "result", subtype: "success", isError: false, text: lastText, model, costUsd: null, total_cost_usd: null,
          usage: { input_tokens: Math.max(0, (u.input_tokens ?? 0) - cached), output_tokens: u.output_tokens ?? 0, cache_read_input_tokens: cached, cache_creation_input_tokens: u.cache_write_input_tokens ?? 0 },
          durationMs: null,
        }];
      }
      case "turn.failed":
        return [{ type: "result", subtype: "error", isError: true, text: rec.error?.message ?? "turn failed", model, costUsd: null, total_cost_usd: null, usage: null, durationMs: null }];
      case "error":
        return [{ type: "error", message: String(rec.message ?? "codex error") }];
      default:
        return [];
    }
  };
}
