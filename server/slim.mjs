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

/** Same object when nothing is trimmed. Keys and types never change; only trail arrays get shorter. */
export function slimState(state) {
  let sessions = null;
  for (const [key, ses] of Object.entries(state.sessions ?? {})) {
    if (BUSY.has(ses.status)) continue;
    const trail = trim(ses.trail);
    let subagents = null;
    for (const [id, sub] of Object.entries(ses.subagents ?? {})) {
      const t = trim(sub.trail);
      if (t !== sub.trail) (subagents ??= { ...ses.subagents })[id] = { ...sub, trail: t };
    }
    if (trail === ses.trail && !subagents) continue;
    (sessions ??= { ...state.sessions })[key] = { ...ses, trail, ...(subagents ? { subagents } : {}) };
  }
  return sessions ? { ...state, sessions } : state;
}
