import path from "node:path";

const textOf = (e) => {
  const sub = e.agent_id && e.event !== "SubagentStop";
  let text, kind;
  if (e.event === "UserPromptSubmit") { text = e.prompt; kind = "you"; if (typeof text === "string" && text.trim().startsWith("<")) return null; }
  else if (e.event === "AssistantText") { text = e.text; kind = "assistant"; }
  else if (e.event === "Stop") { text = e.last_assistant_message; kind = "assistant"; }
  else if (e.event === "SubagentStop") { text = e.last_assistant_message; kind = "agent"; }
  else return null;
  if (typeof text !== "string" || !text) return null;
  return { text, kind: sub ? "agent" : kind };
};

function snippetOf(text, term) {
  const flat = text.replace(/\s+/g, " ").trim();
  const at = Math.max(0, flat.toLowerCase().indexOf(term));
  const start = Math.max(0, Math.min(at - 60, flat.length - 160));
  const end = Math.min(flat.length, start + 160);
  const pre = start > 0 ? "…" : "";
  const snippet = pre + flat.slice(start, end) + (end < flat.length ? "…" : "");
  const from = pre.length + at - start;
  return { snippet, match: [from, from + term.length] };
}

export function searchEvents(events, q, { limit = 40, perChat = 5, titles = {} } = {}) {
  const terms = String(q ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length || terms.every(t => t.length < 2)) return { q, chats: [], total: 0 };
  const chats = new Map();
  const prevAssistant = new Map();
  for (const e of events) {
    const key = `${e.host}:${e.session_id}`;
    let chat = chats.get(key);
    if (!chat) {
      chat = { key, host: e.host, session_id: e.session_id, cwd: e.cwd, title: null, first: null, last: "", count: 0, strong: 0, all: [] };
      chats.set(key, chat);
    }
    if (e.event === "UserPromptSubmit" && chat.first === null && typeof e.prompt === "string") chat.first = e.prompt.replace(/\s+/g, " ").trim().slice(0, 80);
    const t = textOf(e);
    if (!t) continue;
    const trimmed = t.text.trim();
    if (e.event === "AssistantText") prevAssistant.set(key, trimmed);
    else if (e.event === "Stop" && prevAssistant.get(key) === trimmed) continue;
    const lower = t.text.toLowerCase();
    if (!terms.every(term => lower.includes(term))) continue;
    const hit = { ts: e.ts, kind: t.kind };
    if (e.agent_id) hit.agent_id = e.agent_id;
    if (e.agent_type) hit.agent_type = e.agent_type;
    Object.assign(hit, snippetOf(t.text, terms[0]));
    chat.all.push(hit);
    chat.count++;
    if (t.kind !== "agent") chat.strong++;
    if (e.ts > chat.last) chat.last = e.ts;
  }
  const found = [...chats.values()].filter(c => c.count);
  found.sort((a, b) => b.strong - a.strong || b.last.localeCompare(a.last));
  return {
    q,
    chats: found.slice(0, limit).map(c => ({
      key: c.key, host: c.host, session_id: c.session_id, cwd: c.cwd,
      title: titles[c.key] ?? (c.first || (c.cwd ? path.basename(c.cwd) : c.session_id)),
      last: c.last, count: c.count, hits: c.all.reverse().slice(0, perChat),
    })),
    total: found.reduce((n, c) => n + c.count, 0),
  };
}
