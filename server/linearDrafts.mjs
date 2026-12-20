// Linear comment drafts queued when a chat linked to an issue finishes a step. Nothing posts except post(), which only its route calls.
import { randomUUID } from "node:crypto";
import { readJson, writeAtomic } from "./jsonFile.mjs";
import { fail } from "./http.mjs";
import { completedStep } from "./turnEnd.mjs";

const KEEP_CLOSED = 50;
export const validId = (v) => typeof v === "string" && /^[A-Za-z0-9_-]{1,127}$/.test(v);

/** The chat as the draft action reads it: my messages and the agent's replies. */
export function chatMessages(transcript) {
  const out = [];
  let lastId;
  for (const e of transcript) {
    if (e.type === "user" && e.text) { out.push({ mine: true, text: e.text }); lastId = undefined; }
    else if (e.type === "assistant_text" && e.text) {
      if (e.messageId && e.messageId === lastId) out[out.length - 1].text += `\n${e.text}`;
      else out.push({ mine: false, text: e.text });
      lastId = e.messageId;
    }
  }
  return out;
}

export function createLinearDrafts({ file, sessions, action, now = () => new Date(), newId = randomUUID } = {}) {
  let drafts = readJson(file, []).filter((d) => d && d.id);
  const todos = new Map();
  const busy = new Set();
  const pending = (d) => d.status === "pending";
  const save = () => {
    drafts = [...drafts.filter(pending), ...drafts.filter((d) => !pending(d)).slice(-KEEP_CLOSED)];
    writeAtomic(file, JSON.stringify(drafts, null, 2));
  };
  const need = (id) => { const d = drafts.find((x) => x.id === id); if (!d) throw fail(404, "No such draft."); return d; };
  const needPending = (id) => {
    const d = need(id);
    if (!pending(d)) throw fail(409, `This draft was already ${d.status}.`);
    if (busy.has(d.id)) throw fail(409, "This draft is already posting.");
    return d;
  };

  /** Called by the session manager when a turn ends. Never throws; a failed draft is skipped. */
  async function turnEnd({ sessionId, events }) {
    let info;
    try { info = sessions.get(sessionId, Infinity); } catch { return null; }
    const issue = info.session.linearIssue;
    const { reason, done } = completedStep(events, todos.get(sessionId) ?? 0);
    todos.set(sessionId, done);
    if (!reason || !validId(issue?.id)) return null;
    const key = `${sessionId}:${issue.id}`;
    if (busy.has(key)) return null;
    busy.add(key);
    try {
      const device = info.session.device ?? "local";
      const { body, basis } = await action("linear", "draft", { issueId: issue.id, messages: chatMessages(info.transcript) }, device);
      const existing = drafts.find((d) => pending(d) && d.sessionId === sessionId && d.issueId === issue.id);
      if (existing) {
        // Josh's edit stays; otherwise the newer turn's draft replaces the body.
        if (!existing.edited && !busy.has(existing.id)) Object.assign(existing, { body, basis, reason, createdAt: now().toISOString() });
        save();
        return existing;
      }
      const d = { id: newId(), sessionId, issueId: issue.id, issueKey: issue.identifier ?? "", issueTitle: issue.title ?? "", body, basis, reason, device, createdAt: now().toISOString(), status: "pending", edited: false };
      drafts.push(d);
      save();
      return d;
    } catch { return null; } finally { busy.delete(key); }
  }

  const list = () => drafts.filter(pending);
  // Inbox-shaped rows so the Inbox can show a draft beside connector items.
  const inboxItems = () => list().map((d) => ({
    provider: "linear", kind: "draft", id: d.id, identifier: d.issueKey, number: 0, title: d.issueTitle, url: "", state: "Draft", updatedAt: d.createdAt,
    labels: [], assignees: [], draft: true, repo: "", sessionId: d.sessionId, reason: d.reason, body: d.body, basis: d.basis,
  }));

  function edit(id, body) {
    const d = needPending(id);
    if (typeof body !== "string" || !body.trim()) throw fail(400, "The comment is empty.");
    Object.assign(d, { body, edited: true });
    save();
    return d;
  }
  function drop(id) { const d = needPending(id); d.status = "dropped"; save(); return d; }
  async function post(id) {
    const d = needPending(id);
    busy.add(d.id);
    try {
      const { url } = await action("linear", "comment", { issueId: d.issueId, body: d.body, confirm: true }, d.device);
      Object.assign(d, { status: "posted", url, postedAt: now().toISOString() });
      save();
      return d;
    } finally { busy.delete(d.id); }
  }

  async function handle(req, res, url, { json, readBody }) {
    const m = /^\/api\/linear-drafts(?:\/([^/]+)(?:\/(post))?)?$/.exec(url.pathname);
    if (!m) return false;
    const [, id, verb] = m;
    const reply = async (fn) => { try { json(res, 200, await fn()); } catch (err) { json(res, err.status ?? 500, { error: err.message }); } };
    if (!id && req.method === "GET") { await reply(() => ({ drafts: list(), items: inboxItems() })); return true; }
    if (id && verb === "post" && req.method === "POST") { await reply(() => post(decodeURIComponent(id)).then((d) => ({ url: d.url, draft: d }))); return true; }
    if (id && !verb && req.method === "PATCH") { readBody(req, res, (b) => reply(() => edit(decodeURIComponent(id), b.body))); return true; }
    if (id && !verb && req.method === "DELETE") { await reply(() => drop(decodeURIComponent(id))); return true; }
    return false;
  }

  return { turnEnd, list, inboxItems, edit, drop, post, handle };
}
