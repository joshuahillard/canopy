import { readJson, writeAtomic } from "./jsonFile.mjs";

// Cloud agent problems Canopy clears itself. Only a read-only re-read of a source Canopy already lists counts as a safe retry
// (codex also refreshes its sign-in inside that read). A run that failed is never run again: Canopy has no retry action for
// GitHub Actions, Codex tasks, Claude routines or Cursor agents, and a re-run could write to an external system.
// Per source: github re-reads `gh run list`; codex re-reads the task list (the read already refreshes an expired sign-in once); claude re-reads
// the routine commits; cursor re-reads the agent list (a missing or rejected key needs Josh); fleet re-reads the vault.
export const MAX_ATTEMPTS = 3;
export const DELAYS_MS = [30_000, 120_000]; // after try 1 and try 2; the third failure goes to Josh
const SCAN_MS = 5 * 60_000;
const DAY_MS = 86_400_000;

const NEEDS = /sign[- ]?in|not set|not accepted|valid format|\b40[134]\b|auth|log ?in|credential|token|permission|denied|forbidden|not found|unauthori[sz]ed/i;
const TRANSIENT = /timed? ?out|timeout|could not be reached|connection (failed|reset|refused|closed)|econn|enotfound|eai_again|etimedout|network|listing failed|could not be created|\b5\d\d\b|rate.?limit|too many requests|\b429\b|temporar|try again/i;

/** A source or fleet error text: retry (transient) or needs Josh (credential, permission, anything not clearly transient). */
export function classify(note) {
  const text = String(note ?? "");
  if (NEEDS.test(text)) return { retry: false, reason: "Needs a sign-in, key or permission from you" };
  if (TRANSIENT.test(text)) return { retry: true, reason: "Looks transient (network, timeout, server or rate limit)" };
  return { retry: false, reason: "Cause is unclear, so it waits for you" };
}

export function createCloudHealer({ cloudAgents, cloudFleet, file, now = Date.now }) {
  const items = readJson(file, { items: {} }).items ?? {};
  let lastScan = 0;
  let busy = null;
  let runs = [];
  const save = () => writeAtomic(file, JSON.stringify({ items }));

  const open = async () => {
    const out = [];
    const agents = await cloudAgents.list();
    runs = agents.runs;
    for (const s of agents.sources) if (!s.reachable && !s.unsupported) out.push({ key: `source:${s.source}`, source: s.source, label: s.label, note: s.note });
    const fleet = await cloudFleet.list();
    if (!fleet.ok) out.push({ key: "fleet", source: "fleet", label: "Cloud agents vault read", note: fleet.note ?? "" });
    return out;
  };
  const reread = async (p) => {
    if (p.source === "fleet") { cloudFleet.refresh(); const f = await cloudFleet.list(); return { ok: f.ok, note: f.note ?? "" }; }
    return cloudAgents.retry(p.source);
  };

  async function scan() {
    const t = now();
    const pending = Object.values(items).some((i) => i.state === "trying" && i.nextAt <= t);
    if (!pending && t - lastScan < SCAN_MS) return;
    lastScan = t;
    const problems = await open();
    const live = new Set(problems.map((p) => p.key));
    for (const i of Object.values(items)) {
      if (!live.has(i.key) && i.state === "trying") Object.assign(i, { state: "fixed", resolvedAt: t });
      else if (!live.has(i.key) && i.state === "needs-josh") delete items[i.key];
      else if (i.state === "fixed" && t - i.resolvedAt > DAY_MS) delete items[i.key];
    }
    for (const p of problems) {
      const verdict = classify(p.note);
      let i = items[p.key];
      if (!i || i.state === "fixed") i = items[p.key] = { key: p.key, label: p.label, source: p.source, note: p.note, attempts: [], state: "trying", nextAt: t, reason: verdict.reason };
      i.note = p.note;
      if (!verdict.retry) { Object.assign(i, { state: "needs-josh", reason: verdict.reason }); continue; }
      if (i.attempts.length < MAX_ATTEMPTS && i.nextAt <= t) {
        const r = await reread(p);
        i.attempts.push({ at: t, ok: r.ok, note: r.note });
        if (r.ok) { Object.assign(i, { state: "fixed", resolvedAt: t }); continue; }
        Object.assign(i, { note: r.note, nextAt: t + DELAYS_MS[i.attempts.length - 1] });
      }
      if (i.attempts.length >= MAX_ATTEMPTS) Object.assign(i, { state: "needs-josh", reason: `Retried ${MAX_ATTEMPTS} times and it still fails` });
    }
    save();
  }

  return {
    /** One pass: classify open source problems, retry the transient ones that are due, clear the ones that recovered. Never throws. */
    sweep() {
      busy ??= scan().catch(() => {}).finally(() => { busy = null; });
      return busy;
    },
    /** What Canopy handled or is handling, for the Cloud agents page. */
    handled() {
      return Object.values(items).map((i) => {
        const n = i.attempts.length;
        const times = `${n} ${n === 1 ? "time" : "times"}`;
        const line = i.state === "fixed" ? (n ? `Retried ${times}, fixed` : "Cleared on its own")
          : i.state === "trying" ? `Retrying, ${n} of ${MAX_ATTEMPTS} tries used`
            : n ? `Retried ${times}, still failing. Needs you: ${i.note}` : `Needs you: ${i.reason}`;
        return { key: i.key, label: i.label, state: i.state, at: i.resolvedAt ?? i.attempts.at(-1)?.at ?? i.nextAt, line };
      }).sort((a, b) => b.at - a.at);
    },
    /** Items for the Inbox: cloud needs-Josh items, source problems Canopy could not clear, and runs that failed in the last day. */
    attention({ fleet }) {
      const t = now();
      const link = (rel) => (fleet?.vault && rel ? `obsidian://open?path=${encodeURIComponent(`${fleet.vault}/${rel}`)}` : "");
      const act = (href, label) => [...(href ? [{ id: "open", label }] : []), { id: "snooze", label: "Snooze" }];
      const out = [];
      for (const n of fleet?.needs ?? []) {
        const href = link(n.report);
        const kind = n.kind === "approval" ? "Approval" : n.kind === "decision" ? "Decision" : "Needs you";
        out.push({ source: "cloud", sourceId: n.id, dedupeKey: `cloud:need:${n.id}`, urgency: n.severity === "high" ? "now" : "today", title: `${n.agent}: ${n.title}`, body: [`${kind} waiting on ${n.agent}`, n.context, n.due ? `Due ${n.due}` : ""].filter(Boolean).join(". "), link: href, actions: act(href, "Open report"), createdAt: new Date(fleet.agents?.find((a) => a.name === n.agent)?.lastAt ?? fleet.generatedAt).toISOString() });
      }
      for (const i of Object.values(items)) {
        if (i.state !== "needs-josh") continue;
        out.push({ source: "cloud", sourceId: i.key, dedupeKey: `cloud:source:${i.key}`, urgency: "today", title: `${i.label} is not readable`, body: `${i.note}. ${i.attempts.length ? `Canopy retried ${i.attempts.length} times. ` : ""}${i.reason}.`, link: "", actions: act("", ""), createdAt: new Date(i.attempts.at(-1)?.at ?? i.nextAt).toISOString() });
      }
      for (const r of runs) {
        if (r.status !== "failed" || !r.startedAt || t - r.startedAt > DAY_MS) continue;
        const href = /^https:\/\//.test(r.url ?? "") ? r.url : "";
        out.push({ source: "cloud", sourceId: r.id, dedupeKey: `cloud:run:${r.id}`, urgency: "today", title: `Failed run: ${r.name}`, body: `${r.source} run failed${r.repo ? ` in ${r.repo}` : ""}. Canopy has no safe re-run for this source.`, link: href, actions: act(href, "Open run"), createdAt: new Date(r.startedAt).toISOString() });
      }
      return out;
    },
  };
}
