import path from "node:path";
import { estimatedCost, tokenCount } from "../web/src/numbers.ts";
import { pathsFromTool } from "./contentProject.mjs";

export const dayKey = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const num = (v) => (Number.isFinite(v) && v > 0 ? v : 0);

const ID_MEMORY = 64;
const CLAUDE_MARKS = [Buffer.from('"usage"'), Buffer.from('"tool_result"')];
const TOOL_ID_MEMORY = 256;
const TOUCH_CAP = 200;
const CODEX_MARKS = [Buffer.from('"turn_context"'), Buffer.from('"session_meta"'), Buffer.from('"token_count"'),
  Buffer.from('"function_call"'), Buffer.from('"custom_tool_call"')];

const UUID_TAIL = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/i;

// Claude: transcript name; a subagent transcript under <sessionId>/subagents/ counts toward its parent.
// Codex: the trailing UUID of rollout-<timestamp>-<uuid>.jsonl.
export function sessionOf(file, engine) {
  if (engine === "codex") return file.match(UUID_TAIL)?.[1] ?? path.basename(file, ".jsonl");
  const dir = path.dirname(file);
  if (path.basename(dir) === "subagents") return path.basename(path.dirname(dir));
  return path.basename(file, ".jsonl");
}

export const newFileState = (engine, session) => ({
  engine, session, size: 0, mtimeMs: 0, offset: 0, ids: [], pending: {}, calls: {}, toolIds: [], codex: { model: null, cwd: null, last: null }, minutes: new Set(), days: {}, touch: {}, meta: { first: null, last: null, cwd: null },
});

function dayOf(fileState, ms) {
  const key = dayKey(ms);
  return (fileState.days[key] ??= {
    byModel: {}, byFolder: {}, agents: {}, activeMinutes: 0, bySession: {}, hours: Array(24).fill(0), tools: {}, cache: {}, facts: {},
  });
}

const toolOf = (fileState, ms, name) => (dayOf(fileState, ms).tools[name] ??= { calls: 0, errors: 0 });

function addCache(fileState, ms, model, reads, saved) {
  if (!reads) return;
  const c = (dayOf(fileState, ms).cache[model] ??= { reads: 0, saved: 0 });
  c.reads += reads; c.saved += saved;
}

function addTouch(fileState, dirs) {
  const t = (fileState.touch ??= {});
  for (const d of dirs ?? []) t[d] = (t[d] ?? 0) + 1;
  const keys = Object.keys(t);
  if (keys.length > TOUCH_CAP) {
    keys.sort((a, b) => t[a] - t[b]);
    for (const k of keys.slice(0, keys.length - TOUCH_CAP)) delete t[k];
  }
}

// parts = [input, output, cacheWrite, cacheRead] for the per-hour facts.
function addUsage(fileState, ms, model, folder, tokens, cost, parts = [0, 0, 0, 0]) {
  const day = dayOf(fileState, ms);
  const meta = (fileState.meta ??= { first: null, last: null, cwd: null });
  meta.first = Math.min(meta.first ?? ms, ms);
  meta.last = Math.max(meta.last ?? ms, ms);
  if (!meta.cwd && folder !== "unknown") meta.cwd = folder;
  const fact = ((day.facts ??= {})[`${new Date(ms).getHours()}|${model}`] ??= [0, 0, 0, 0, 0, 0]);
  parts.forEach((n, i) => { fact[i] += n; });
  fact[4] += cost; fact[5]++;
  const m = (day.byModel[model] ??= { tokens: 0, cost: 0, msgs: 0 });
  m.tokens += tokens; m.cost += cost; m.msgs++;
  const f = (day.byFolder[folder] ??= { tokens: 0, cost: 0 });
  f.tokens += tokens; f.cost += cost;
  const s = (day.bySession[fileState.session] ??= { tokens: 0, cost: 0, minutes: 0, engine: fileState.engine, folder });
  s.tokens += tokens; s.cost += cost;
  s.first = Math.min(s.first ?? ms, ms);
  const minute = Math.floor(ms / 60_000);
  if (!fileState.minutes.has(minute)) {
    fileState.minutes.add(minute);
    day.activeMinutes++;
    s.minutes = (s.minutes ?? 0) + 1;
    day.hours[new Date(ms).getHours()]++;
  }
}

export function claudeLine(fs_, buf) {
  const pendingIds = Object.keys(fs_.calls);
  const hasUsage = buf.includes(CLAUDE_MARKS[0]);
  const hasResult = pendingIds.length > 0 && buf.includes(CLAUDE_MARKS[1]) && pendingIds.some((id) => buf.includes(id));
  if (!hasUsage && !hasResult) return;
  let line;
  try { line = JSON.parse(buf.toString("utf8")); } catch { return; }
  const ms = Date.parse(line.timestamp);
  if (!Number.isFinite(ms)) return;
  if (line.cwd && !(fs_.meta ??= { first: null, last: null, cwd: null }).cwd) fs_.meta.cwd = line.cwd;
  const msg = line.message;
  const content = Array.isArray(msg?.content) ? msg.content : [];
  if (msg?.role === "assistant") {
    for (const block of content) {
      if (block?.type !== "tool_use" || !block.id || !block.name) continue;
      if (block.name === "Agent" || block.name === "Task") fs_.pending[block.id] = block.input?.subagent_type || "general-purpose";
      // Claude Code writes a message once per content block; each tool_use id counts once.
      if (fs_.toolIds.includes(block.id)) continue;
      fs_.toolIds.push(block.id);
      if (fs_.toolIds.length > TOOL_ID_MEMORY) fs_.toolIds.shift();
      addTouch(fs_, pathsFromTool(block.name, block.input));
      fs_.calls[block.id] = block.name;
      toolOf(fs_, ms, block.name).calls++;
    }
    const u = msg.usage;
    if (!u || !msg.model || msg.model === "<synthetic>") return;
    if (msg.id) {
      if (fs_.ids.includes(msg.id)) return;
      fs_.ids.push(msg.id);
      if (fs_.ids.length > ID_MEMORY) fs_.ids.shift();
    }
    const w1h = num(u.cache_creation?.ephemeral_1h_input_tokens);
    const t = {
      input: num(u.input_tokens),
      output: num(u.output_tokens),
      cacheRead: num(u.cache_read_input_tokens),
      cacheWrite: u.cache_creation?.ephemeral_5m_input_tokens != null
        ? num(u.cache_creation.ephemeral_5m_input_tokens)
        : Math.max(0, num(u.cache_creation_input_tokens) - w1h),
      cacheWrite1h: w1h,
    };
    addUsage(fs_, ms, msg.model, line.cwd ?? "unknown", tokenCount(t), estimatedCost(msg.model, t),
      [t.input, t.output, t.cacheWrite + t.cacheWrite1h, t.cacheRead]);
    const saved = msg.model.startsWith("claude")
      ? estimatedCost(msg.model, { input: t.cacheRead }) - estimatedCost(msg.model, { cacheRead: t.cacheRead }) : 0;
    addCache(fs_, ms, msg.model, t.cacheRead, saved);
    return;
  }
  for (const block of content) {
    if (block?.type !== "tool_result") continue;
    const name = fs_.calls[block.tool_use_id];
    if (name) {
      delete fs_.calls[block.tool_use_id];
      if (block.is_error === true) toolOf(fs_, ms, name).errors++;
    }
    const type = block?.type === "tool_result" && fs_.pending[block.tool_use_id];
    if (!type) continue;
    delete fs_.pending[block.tool_use_id];
    const a = (dayOf(fs_, ms).agents[type] ??= { ok: 0, failed: 0 });
    if (block.is_error === true) a.failed++; else a.ok++;
  }
}

export function codexLine(fs_, buf) {
  if (!CODEX_MARKS.some((m) => buf.includes(m))) return;
  let line;
  try { line = JSON.parse(buf.toString("utf8")); } catch { return; }
  const p = line.payload ?? {};
  const c = fs_.codex;
  if (line.type === "turn_context") {
    if (p.model) c.model = p.model;
    if (p.cwd) c.cwd = p.cwd;
    return;
  }
  if (line.type === "session_meta") {
    if (p.cwd && !c.cwd) c.cwd = p.cwd;
    return;
  }
  const ms = Date.parse(line.timestamp);
  if (!Number.isFinite(ms)) return;
  // Codex logs no reliable failure flag on tool output, so errors stay 0.
  if (line.type === "response_item" && (p.type === "function_call" || p.type === "custom_tool_call") && p.name) {
    toolOf(fs_, ms, p.name).calls++;
    try {
      const a = typeof p.arguments === "string" ? JSON.parse(p.arguments) : p.arguments ?? {};
      const shell = p.name === "shell" || p.name === "shell_command";
      const cmd = Array.isArray(a.command) ? a.command.join(" ") : a.command;
      addTouch(fs_, pathsFromTool(shell ? "Bash" : p.name, shell ? { command: cmd } : a));
    } catch { /* arguments not JSON */ }
    return;
  }
  if (line.type !== "event_msg" || p.type !== "token_count" || !p.info?.last_token_usage) return;
  const u = p.info.last_token_usage;
  // Codex re-emits the same token_count; the cumulative total only repeats on a re-emit.
  const key = JSON.stringify(p.info.total_token_usage ?? u);
  if (key === c.last) return;
  c.last = key;
  const tokens = Math.max(0, num(u.input_tokens) - num(u.cached_input_tokens)) + num(u.output_tokens);
  addUsage(fs_, ms, c.model ?? "unknown", c.cwd ?? "unknown", tokens, 0,
    [Math.max(0, num(u.input_tokens) - num(u.cached_input_tokens)), num(u.output_tokens), 0, num(u.cached_input_tokens)]);
  addCache(fs_, ms, c.model ?? "unknown", num(u.cached_input_tokens), 0);
}

// A chat starts at its first timestamped line (a prompt, or Codex session meta), not at its first billed reply.
export function noteStart(fs_, buf) {
  const meta = (fs_.meta ??= { first: null, last: null, cwd: null });
  if (meta.first != null) return;
  let ms;
  try { ms = Date.parse(JSON.parse(buf.toString("utf8")).timestamp); } catch { return; }
  if (Number.isFinite(ms)) meta.first = ms;
}
