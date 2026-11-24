import { isObj } from "./claudeAdapter.mjs";
import { envVar } from "./platform.mjs";
import fs from "node:fs";
import path from "node:path";


const SANDBOX = { bypassPermissions: ["--dangerously-bypass-approvals-and-sandbox"], plan: ["-s", "read-only"] };

// The prompt goes on stdin. A resumed turn takes the thread id as a positional argument.
// `codex exec resume` rejects -C, -s and --add-dir, so a resumed turn sets the sandbox through -c config overrides.
export function buildCodexArgs({ model, mode = "default", cwd, resume, images = [], addDirs = [] }) {
  if (resume && !/^\w[\w.-]*$/.test(String(resume))) throw new Error("bad resume id");
  const imgFlags = images.flatMap((file) => ["-i", file]);
  const extra = addDirs.filter((d) => typeof d === "string" && d.trim());
  const sandbox = SANDBOX[mode] || ["-s", "workspace-write"];
  if (!resume) {
    return ["exec", "--json", "-m", model, "--skip-git-repo-check", "-C", cwd, ...sandbox,
      ...(extra.length ? ["--add-dir", ...extra] : []), ...imgFlags];
  }
  return [
    "exec", "resume", resume, "--json", "-m", model, "--skip-git-repo-check",
    ...(sandbox[0] === "-s" ? ["-c", `sandbox_mode="${sandbox[1]}"`] : sandbox),
    ...(extra.length ? ["-c", `sandbox_workspace_write.writable_roots=${JSON.stringify(extra)}`] : []),
    ...imgFlags,
  ];
}

// npm installs a CLI on Windows as a .cmd shim that Node cannot spawn; run the file the shim points at instead.
// `name` is also the CANOPY_<NAME> override. A shim this cannot read stays a .cmd, for platform.runCommand.
export function cliCommand(name, { env = process.env, win = process.platform === "win32" } = {}) {
  const set = envVar(name.toUpperCase(), env);
  if (!win) return [set || name];
  if (set) return /\.(cmd|bat)$/i.test(set) ? shimTarget(set) : [set];
  for (const d of (env.PATH || env.Path || "").split(";").filter(Boolean)) {
    if (fs.existsSync(path.win32.join(d, `${name}.exe`))) return [path.win32.join(d, `${name}.exe`)];
    if (fs.existsSync(path.win32.join(d, `${name}.cmd`))) return shimTarget(path.win32.join(d, `${name}.cmd`));
  }
  return [name];
}

function shimTarget(cmd) {
  let text = "";
  try { text = fs.readFileSync(cmd, "utf8"); } catch {}
  for (const [, rel] of text.matchAll(/"%dp0%\\([^"]+)"/g)) {
    if (/^node\.exe$/i.test(rel)) continue;
    const file = path.win32.join(path.win32.dirname(cmd), rel);
    if (!fs.existsSync(file)) break;
    if (/\.(c|m)?js$/i.test(file)) return [process.execPath, file];
    if (/\.exe$/i.test(file)) return [file];
    break;
  }
  return [cmd];
}
export const codexCommand = () => cliCommand("codex");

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
