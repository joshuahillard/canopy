import { test } from "node:test";
import assert from "node:assert/strict";
import { slimState } from "./slim.mjs";

const T0 = Date.parse("2026-01-01T00:00:00Z");
const at = (sec, extra) => ({ ts: new Date(T0 + sec * 1000).toISOString(), kind: "tool", text: `t${sec}`, ...extra });
const ses = (status, tr, subs = {}) => ({ status, trail: tr, subagents: subs, started: new Date(T0).toISOString(), last_seen: tr.at(-1)?.ts });
// Same sum as activeIntervals in web/src/dashboard/timeByProject.ts: consecutive gaps, each capped at 5 minutes.
const active = (s) => {
  const st = [s.started, s.last_seen, ...s.trail.map((e) => e.ts)].map(Date.parse).sort((a, b) => a - b);
  let ms = 0;
  for (let i = 1; i < st.length; i++) ms += Math.min(st[i] - st[i - 1], 300_000);
  return ms;
};

test("idle chat keeps its tail, first entry, first ask and every start", () => {
  const tr = [at(0, { kind: "start", text: "" }), at(1, { kind: "ask", text: "first", iteration: 1 }), at(2, { kind: "start", text: "sub", agent_id: "x" }),
    ...Array.from({ length: 150 }, (_, i) => at(3 + i))];
  const out = slimState({ sessions: { k: ses("idle", tr) } });
  const t = out.sessions.k.trail;
  assert.equal(t[1].text, "first");
  assert.equal(t.filter((e) => e.kind === "start").length, 2);
  assert.equal(t.at(-1).text, "t152");
  assert.ok(t.length <= 11 + 1, `kept ${t.length}`);
  assert.equal(tr.length, 153);
  assert.deepEqual(Object.keys(out.sessions.k), Object.keys(ses("idle", tr)));
});

test("dashboard time is the same before and after the trim", () => {
  // Bursts, a 4 minute stretch of 20 s steps, a 40 minute pause, then 3 minute steps.
  const secs = [];
  let t = 0;
  for (let i = 0; i < 40; i++) secs.push((t += 5));
  for (let i = 0; i < 12; i++) secs.push((t += 20));
  secs.push((t += 2400));
  for (let i = 0; i < 30; i++) secs.push((t += 180));
  for (let i = 0; i < 25; i++) secs.push((t += 7));
  const s = ses("idle", secs.map((x) => at(x)));
  const out = slimState({ sessions: { k: s } }).sessions.k;
  assert.ok(out.trail.length < s.trail.length / 2);
  assert.equal(active(out), active(s));
  assert.ok(out.trail.some((e) => e.text === `t${secs[51]}`) && out.trail.some((e) => e.text === `t${secs[52]}`), "both sides of the long pause stay");
});

test("subagent trails are trimmed the same way", () => {
  const sub = { agent_id: "a", status: "done", trail: Array.from({ length: 100 }, (_, i) => at(i)) };
  const out = slimState({ sessions: { k: ses("ended", [at(0), at(1)], { a: sub }) } });
  assert.ok(out.sessions.k.subagents.a.trail.length <= 10);
  assert.equal(out.sessions.k.subagents.a.agent_id, "a");
});

test("working and waiting chats are untouched; same object when nothing trims", () => {
  const long = Array.from({ length: 150 }, (_, i) => at(i));
  const state = { sessions: { w: ses("working", long), q: ses("waiting", long), s: ses("idle", long.slice(0, 6)) } };
  assert.equal(slimState(state), state);
});
