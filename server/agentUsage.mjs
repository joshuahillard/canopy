import { claudeProjects } from "./homes.mjs";
import { num } from "./usage.mjs";
import fs from "node:fs";
import path from "node:path";

// Claude Code writes each subagent's transcript to <project>/<sessionId>/subagents/agent-<agentId>.jsonl.
// Hooks carry no model or usage for subagents, so the served state takes both from that file.
const INDEX_MS = 30_000;
const NL = 0x0a;
const USAGE = Buffer.from('"usage"');
// codex exec prints a header with "workdir:", "model: <id>" and "provider:" lines; the wrapper's tool result keeps it.
// The raw JSONL line holds the newline as the two characters backslash and n, so the cheap check runs on the raw bytes.
const CODEX_HEADER = Buffer.from("\\nprovider: ");
const CODEX_MODEL = /^workdir: [^\n]*\nmodel: ([\w.\-]+)\nprovider: /m;
// codex exec ends with "tokens used" and the total on the next line. cursor-agent --output-format json prints one
// result object with a usage block; its text format reports no tokens, so those cards stay without a count.
const CODEX_TOKENS = /^tokens used\n([\d,]+)$/gm;
const CODEX_SESSION = /^session id: ([\w-]+)$/m;
const CURSOR_RESULT = /^\{"type":"result".*$/gm;
const ENGINE_HINTS = [CODEX_HEADER, Buffer.from("session id: "), Buffer.from("tokens used"), Buffer.from("inputTokens")];
// The cursor wrapper runs cursor-agent's agent.ps1 with --model "<id>" in a Bash call. Only a line that starts the call
// or a statement after ; or && (after optional VAR= assignments, quoted values allowed) counts. Single-quoted text is
// dropped first, so an echo or a comment that quotes a call is ignored.
const CURSOR_CALL = Buffer.from("cursor-agent");
const SINGLE_QUOTED = /'[^'\n]*'/g;
// On macOS and Linux the call is the cursor-agent binary itself.
const CURSOR_MODEL = /(?:^|[;&]\s*)(?:[A-Za-z_]\w*=(?:"[^"\n]*"|\S*)\s+)*(?:(?:powershell|pwsh)(?:\.exe)?\s[^\n]*?-File\s+(?:"[^"\n]*cursor-agent[\\/]agent\.ps1"|\S*cursor-agent[\\/]agent\.ps1)|"?(?:[^\s"]*\/)?cursor-agent"?)\s[^\n]*?--model[ =]"?([\w.\-]+)/m;
const AGENT_ID = /^[A-Za-z0-9_-]+$/;
// Engine wrappers dispatch to Codex or Cursor; their transcript holds the wrapper's Claude usage, not the engine's.
const WRAPPERS = new Set(["codex", "cursor", "grok"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const emptyTokens = () => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 });

export const newTranscript = () => ({ size: 0, mtimeMs: 0, offset: 0, seen: new Set(), model: null, engineModel: null, cursorModel: null, codexTokens: 0, codexTotals: new Map(), codexRun: null, cursorTokens: 0, results: new Set(), tokens: emptyTokens(), byModel: {} });

/** Reads engine output from tool results; prompts and assistant text never count. The first codex exec header names
 *  the model. Each distinct codex "tokens used" total after it, and each cursor-agent JSON usage, adds up. */
function addEngineResults(t, buf) {
  let line;
  try { line = JSON.parse(buf.toString("utf8")); } catch { return; }
  if (line?.type !== "user" || !Array.isArray(line.message?.content)) return;
  for (const block of line.message.content) {
    if (block?.type !== "tool_result") continue;
    if (block.tool_use_id) {
      if (t.results.has(block.tool_use_id)) continue;
      t.results.add(block.tool_use_id);
    }
    const texts = typeof block.content === "string" ? [block.content] : Array.isArray(block.content) ? block.content.map((c) => c?.text ?? "") : [];
    for (const text of texts) {
      t.engineModel ??= CODEX_MODEL.exec(text)?.[1] ?? null;
      // Totals are kept per codex run, named by the session id line under its header. The wrapper often reads codex
      // output in pieces, so the header, the id and the total can sit in separate results, and some are read twice.
      if (t.engineModel) {
        t.codexRun = CODEX_SESSION.exec(text)?.[1] ?? t.codexRun;
        for (const [, n] of text.matchAll(CODEX_TOKENS)) t.codexTotals.set(`${t.codexRun}|${n}`, Number(n.replace(/,/g, "")));
      }
      t.codexTokens = [...t.codexTotals.values()].reduce((a, b) => a + b, 0);
      for (const [json] of text.matchAll(CURSOR_RESULT)) {
        let u;
        try { u = JSON.parse(json)?.usage; } catch { continue; }
        if (u) t.cursorTokens += num(u.inputTokens) + num(u.outputTokens) + num(u.cacheWriteTokens);
      }
    }
  }
}

/** The model from the wrapper's own cursor-agent call; prompts, results and quoted text never count. */
function cursorCallModel(buf) {
  let line;
  try { line = JSON.parse(buf.toString("utf8")); } catch { return null; }
  if (line?.type !== "assistant" || !Array.isArray(line.message?.content)) return null;
  for (const block of line.message.content) {
    const cmd = block?.type === "tool_use" ? block.input?.command : null;
    const m = typeof cmd === "string" ? CURSOR_MODEL.exec(cmd.replace(SINGLE_QUOTED, "''")) : null;
    if (m) return m[1];
  }
  return null;
}

/** Adds one transcript line. Claude Code repeats a message once per content block; each message id counts once.
 *  The first codex exec header wins, so a later tool result that quotes one cannot relabel the worker. */
export function addLine(t, buf) {
  if (ENGINE_HINTS.some((h) => buf.includes(h))) addEngineResults(t, buf);
  if (!t.cursorModel && buf.includes(CURSOR_CALL)) t.cursorModel = cursorCallModel(buf);
  if (!buf.includes(USAGE)) return;
  let line;
  try { line = JSON.parse(buf.toString("utf8")); } catch { return; }
  const msg = line?.message;
  const u = msg?.usage;
  if (line.type !== "assistant" || !u || typeof msg.model !== "string" || msg.model.startsWith("<")) return;
  if (msg.id) {
    if (t.seen.has(msg.id)) return;
    t.seen.add(msg.id);
  }
  const w1h = num(u.cache_creation?.ephemeral_1h_input_tokens);
  const add = {
    input: num(u.input_tokens),
    output: num(u.output_tokens),
    cacheRead: num(u.cache_read_input_tokens),
    cacheWrite: u.cache_creation?.ephemeral_5m_input_tokens != null
      ? num(u.cache_creation.ephemeral_5m_input_tokens)
      : Math.max(0, num(u.cache_creation_input_tokens) - w1h),
    cacheWrite1h: w1h,
  };
  t.model = msg.model;
  const m = (t.byModel[msg.model] ??= emptyTokens());
  for (const [k, v] of Object.entries(add)) { t.tokens[k] += v; m[k] += v; }
}

/** Reads complete lines from t.offset onward; a torn last line waits for the next read. */
export async function readTranscript(file, t) {
  const stat = await fs.promises.stat(file);
  if (stat.size === t.size && stat.mtimeMs === t.mtimeMs) return false;
  if (stat.size < t.offset) Object.assign(t, newTranscript());
  let carry = null;
  let offset = t.offset;
  for await (const chunk of fs.createReadStream(file, { start: t.offset, highWaterMark: 1 << 20 })) {
    const buf = carry ? Buffer.concat([carry, chunk]) : chunk;
    let from = 0;
    let nl;
    while ((nl = buf.indexOf(NL, from)) !== -1) {
      if (nl > from) addLine(t, buf.subarray(from, nl));
      from = nl + 1;
    }
    offset += from;
    carry = from < buf.length ? Buffer.from(buf.subarray(from)) : null;
  }
  t.offset = offset;
  t.size = stat.size;
  t.mtimeMs = stat.mtimeMs;
  return true;
}

/** Copies a subagent with the transcript's model and usage; keeps the hook fields when the transcript has none. */
export function withTranscript(sub, t) {
  if (WRAPPERS.has(sub.agent_type)) {
    const codex = sub.agent_type === "codex";
    const engine = codex ? t?.engineModel : sub.agent_type === "cursor" ? t?.cursorModel : null;
    const tokens = codex ? t?.codexTokens : sub.agent_type === "cursor" ? t?.cursorTokens : 0;
    const next = {};
    if (engine && sub.engine_model !== engine) next.engine_model = engine;
    if (tokens && sub.engine_tokens !== tokens) next.engine_tokens = tokens;
    return Object.keys(next).length ? { ...sub, ...next } : sub;
  }
  if (!t?.model) return sub;
  const ids = sub.usageMessageIds ?? [];
  return {
    ...sub,
    model: t.model,
    tokens: { ...t.tokens },
    tokensByModel: structuredClone(t.byModel),
    // Every counted id goes along so the client never counts a message twice when the tailer posts it later.
    usageMessageIds: [...new Set([...ids, ...t.seen])],
  };
}

export function createAgentUsage({ root = claudeProjects() } = {}) {
  const dirs = new Map();
  const files = new Map();
  let indexedAt = -Infinity;
  let version = 0;

  async function index() {
    indexedAt = Date.now();
    let projects;
    try { projects = await fs.promises.readdir(root, { withFileTypes: true }); } catch { return; }
    for (const p of projects) {
      if (!p.isDirectory() || p.name.startsWith(".")) continue;
      let entries;
      try { entries = await fs.promises.readdir(path.join(root, p.name), { withFileTypes: true }); } catch { continue; }
      for (const e of entries) if (e.isDirectory() && UUID.test(e.name)) dirs.set(e.name, path.join(root, p.name, e.name, "subagents"));
    }
  }

  return {
    get version() { return version; },

    /** Returns the state with transcript usage on each matched subagent, or the same object when none match. */
    apply(state) {
      let out = null;
      for (const [key, ses] of Object.entries(state.sessions)) {
        let subs = null;
        for (const [id, sub] of Object.entries(ses.subagents ?? {})) {
          const next = withTranscript(sub, files.get(`${ses.session_id}/${id}`));
          if (next === sub) continue;
          subs ??= { ...ses.subagents };
          subs[id] = next;
        }
        if (!subs) continue;
        out ??= { ...state, sessions: { ...state.sessions } };
        out.sessions[key] = { ...ses, subagents: subs };
      }
      return out ?? state;
    },

    /** Reads new transcript lines for every subagent in the state. Returns true when any transcript changed. */
    async refresh(state) {
      const sessions = Object.values(state.sessions).filter((s) => Object.keys(s.subagents ?? {}).length);
      if (sessions.some((s) => !dirs.has(s.session_id)) && Date.now() - indexedAt >= INDEX_MS) await index();
      let changed = false;
      for (const ses of sessions) {
        const dir = dirs.get(ses.session_id);
        if (!dir) continue;
        for (const id of Object.keys(ses.subagents)) {
          if (!AGENT_ID.test(id)) continue;
          const key = `${ses.session_id}/${id}`;
          const t = files.get(key) ?? newTranscript();
          try {
            if (!(await readTranscript(path.join(dir, `agent-${id}.jsonl`), t))) continue;
          } catch { continue; }
          files.set(key, t);
          changed = true;
        }
      }
      if (changed) version++;
      return changed;
    },
  };
}
