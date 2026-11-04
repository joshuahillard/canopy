// The board only needs a chat's full trail while the chat is moving. A finished chat keeps its last entries, its first entry,
// first ask and every start, and enough entries in between that no kept gap passes GAP_CAP_MS. The dashboard sums consecutive
// gaps capped at that length (web/src/dashboard/timeByProject.ts), so its totals stay exactly the same.
const KEEP_TAIL = 8;
const GAP_CAP_MS = 5 * 60_000;
const BUSY = new Set(["working", "waiting"]);

function trim(trail) {
  if (!Array.isArray(trail) || trail.length <= KEEP_TAIL) return trail;
  const must = new Set([0]);
  for (let i = trail.length - KEEP_TAIL; i < trail.length; i++) must.add(i);
  let ask = trail.findIndex((t) => t.kind === "ask");
  if (ask >= 0) must.add(ask);
  ask = trail.findIndex((t) => t.kind === "ask" && !t.agent_id && t.iteration === 1);
  if (ask >= 0) must.add(ask);
  trail.forEach((t, i) => { if (t.kind === "start") must.add(i); });
  const ms = trail.map((t) => Date.parse(t.ts));
  const keep = [];
  let last = -1;
  for (let i = 0; i < trail.length; i++) {
    // Dropping entry i is safe only while the next entry stays within the cap of the last one kept.
    if (must.has(i) || !(ms[i + 1] - ms[last] <= GAP_CAP_MS)) { keep.push(i); last = i; }
  }
  return keep.length === trail.length ? trail : keep.map((i) => trail[i]);
}

const EDIT_TOOLS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const FILES_CAP = 20;
const SUB_TAIL = 2;

/**
 * What a worker's row needs without its trail: counts, the last step, and the files it changed (the tool summary of an
 * edit entry is the path). The full trail comes from GET /api/trail.
 */
export function trailSummary(trail) {
  const files = new Set();
  let tools = 0, edits = 0, last = null;
  for (const t of trail) {
    if (t.kind !== "tool") continue;
    tools++;
    last = t;
    if (EDIT_TOOLS.has(t.tool_name)) { edits++; if (t.text) files.add(t.text); }
  }
  return { tools, edits, last: last ? { ts: last.ts, text: last.text } : null, files: [...files].slice(0, FILES_CAP), total: trail.length };
}

function slimSub(sub) {
  if (!Array.isArray(sub.trail) || sub.trail.length <= SUB_TAIL) return sub;
  return { ...sub, trail: sub.trail.slice(-SUB_TAIL), trail_summary: trailSummary(sub.trail) };
}

/**
 * Same object when nothing is trimmed. Keys and types never change; trail arrays get shorter. Every subagent, busy chats
 * included, keeps its last two entries plus trail_summary: its status, age and step come from last_seen and current_tool,
 * and the web fetches the full trail from /api/trail only when a view opens it.
 */
export function slimState(state) {
  let sessions = null;
  for (const [key, ses] of Object.entries(state.sessions ?? {})) {
    const trail = BUSY.has(ses.status) ? ses.trail : trim(ses.trail);
    let subagents = null;
    for (const [id, sub] of Object.entries(ses.subagents ?? {})) {
      const slim = slimSub(sub);
      if (slim !== sub) (subagents ??= { ...ses.subagents })[id] = slim;
    }
    if (trail === ses.trail && !subagents) continue;
    (sessions ??= { ...state.sessions })[key] = { ...ses, trail, ...(subagents && { subagents }) };
  }
  return sessions ? { ...state, sessions } : state;
}
