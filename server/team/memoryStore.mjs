import { randomUUID } from "node:crypto";

// In-memory stand-in for store.mjs, for tests and the e2e team harness. clock.t is the current time in ms.
export function memoryStore(clock) {
  const s = { web: new Map(), sessions: new Map(), events: [], audit: [] };
  return {
    s,
    async createWebSession(w) { const t = randomUUID(); s.web.set(t, { ...w, groupsAt: new Date(clock.t) }); return t; },
    async claimGroupsRefresh(t, sec) {
      const w = s.web.get(t);
      if (!w || clock.t - w.groupsAt.getTime() < sec * 1000) return false;
      w.groupsAt = new Date(clock.t);
      return true;
    },
    async updateWebSessionGroups(t, u) { Object.assign(s.web.get(t), u, { groupsAt: new Date(clock.t) }); },
    async getWebSession(t) { return s.web.get(t) ?? null; },
    async deleteWebSession(t) { s.web.delete(t); },
    async latestGroups(sub) { return [...s.web.values()].reverse().find((w) => w.sub === sub)?.groups ?? null; },
    async createSession(r) { s.sessions.set(r.id, { ...r, podName: null, createdAt: new Date(clock.t).toISOString() }); },
    async getSession(id) { return s.sessions.get(id) ?? null; },
    async listSessions({ ownerSub } = {}) { return [...s.sessions.values()].filter((x) => !ownerSub || x.ownerSub === ownerSub).reverse(); },
    async countActive(sub) { return [...s.sessions.values()].filter((x) => x.ownerSub === sub && x.status !== "ended").length; },
    async setStatus(id, status, podName) { Object.assign(s.sessions.get(id), { status, podName }); },
    async end(id) { Object.assign(s.sessions.get(id), { status: "ended", endedAt: new Date(clock.t).toISOString() }); },
    async listActive() { return [...s.sessions.values()].filter((x) => x.status !== "ended"); },
    async appendEvent(id, e) { s.events.push({ id, ...e }); },
    async events(id, after = 0) { return s.events.filter((e) => e.id === id && e.seq > after).map(({ id: _i, ...e }) => e); },
    async lastSeq(id) { return Math.max(0, ...s.events.filter((e) => e.id === id).map((e) => e.seq)); },
    async audit(r) { s.audit.push(r); },
    async listAudit(n) { return s.audit.slice(-n).reverse(); },
    async ping() { return true; },
    locks: new Set(),
    async tryFollowLock(id) { if (this.locks.has(id)) return false; this.locks.add(id); return true; },
    async releaseFollowLock(id) { this.locks.delete(id); },
  };
}
