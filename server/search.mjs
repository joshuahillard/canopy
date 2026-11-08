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
  // Table pipes, headings and emphasis marks read as noise in a one-line preview.
  const flatten = (x) => x.replace(/-{3,}|[`*#>|]+/g, " ").replace(/\s+/g, " ").trim();
  const flat = flatten(text);
  const shown = flatten(term);
  const lower = flat.toLowerCase();
  // Marks the flattening strips ("c#") leave a bare letter; prefer the standalone one over the same letters inside another word.
  const word = (c) => c !== undefined && /[\p{L}\p{N}_]/u.test(c);
  let found = shown ? lower.indexOf(shown) : -1;
  for (let i = found; i >= 0; i = lower.indexOf(shown, i + 1)) if (!word(lower[i - 1]) && !word(lower[i + shown.length])) { found = i; break; }
  const at = Math.max(0, found);
  const start = Math.max(0, Math.min(at - 60, flat.length - 160));
  const end = Math.min(flat.length, start + 160);
  const pre = start > 0 ? "…" : "";
  const snippet = pre + flat.slice(start, end) + (end < flat.length ? "…" : "");
  const from = pre.length + at - start;
  return { snippet, match: found < 0 ? [0, 0] : [from, from + shown.length] };
}

export function searchEvents(events, q, { limit = 40, perChat = 5, titles = {} } = {}) {
  const terms = String(q ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length || terms.every(t => t.length < 2)) return { q, chats: [], total: 0 };
  const chats = new Map();
  const turnReplies = new Map();
  for (const e of events) {
    if (!e || typeof e.ts !== "string") continue;
    const key = e.key ?? `${e.host}:${e.session_id}`;
    let chat = chats.get(key);
    if (!chat) {
      chat = { key, host: e.host, session_id: e.session_id, cwd: typeof e.cwd === "string" ? e.cwd : null, title: null, first: null, last: "", count: 0, strong: 0, all: [], seen: new Set() };
      chats.set(key, chat);
    }
    if (e.event === "UserPromptSubmit" && chat.first === null && typeof e.prompt === "string" && !e.agent_id && !e.prompt.trim().startsWith("<")) chat.first = e.prompt.replace(/\s+/g, " ").trim().slice(0, 80);
    const t = textOf(e);
    if (!t) continue;
    const trimmed = t.text.trim();
    if (e.event === "UserPromptSubmit" && !e.agent_id) turnReplies.set(key, []);
    // A Stop repeats a longer or shorter copy of a reply from the same turn.
    const replies = turnReplies.get(key) ?? [];
    if (e.event === "AssistantText" && !e.agent_id) { replies.push(trimmed); turnReplies.set(key, replies); }
    // Replies are capped at 2,000 characters, so a longer Stop can hold words its reply lost; skip it only when the reply already matched.
    else if (e.event === "Stop" && replies.some(x => (x.startsWith(trimmed) || trimmed.startsWith(x)) && terms.every(term => x.toLowerCase().includes(term)))) continue;
    const lower = t.text.toLowerCase();
    if (!terms.every(term => lower.includes(term)) || chat.seen.has(trimmed)) continue;
    chat.seen.add(trimmed);
    const preview = snippetOf(t.text, terms[0]);
    const hit = { ts: e.ts, kind: t.kind };
    if (e.agent_id) hit.agent_id = e.agent_id;
    if (e.agent_type) hit.agent_type = e.agent_type;
    Object.assign(hit, preview);
    chat.all.push(hit);
    chat.count++;
    if (t.kind !== "agent") chat.strong++;
    if (e.ts > chat.last) chat.last = e.ts;
  }
  const found = [...chats.values()].filter(c => c.count);
  // Chats where the words appear in the main conversation come first, newest first inside each group.
  found.sort((a, b) => Number(b.strong > 0) - Number(a.strong > 0) || b.last.localeCompare(a.last));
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
