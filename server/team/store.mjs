import { createHash, randomBytes } from "node:crypto";
import pg from "pg";

const sha = (s) => createHash("sha256").update(s).digest("hex");

const SCHEMA = `
CREATE TABLE IF NOT EXISTS web_sessions (id_hash text PRIMARY KEY, sub text NOT NULL, email text, name text, groups jsonb NOT NULL DEFAULT '[]', created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL);
CREATE INDEX IF NOT EXISTS web_sessions_expires_idx ON web_sessions (expires_at);
ALTER TABLE web_sessions ADD COLUMN IF NOT EXISTS refresh_sealed text;
ALTER TABLE web_sessions ADD COLUMN IF NOT EXISTS groups_at timestamptz NOT NULL DEFAULT now();
CREATE TABLE IF NOT EXISTS agent_sessions (id text PRIMARY KEY, owner_sub text NOT NULL, owner_email text, agent text NOT NULL, model text, status text NOT NULL, pod_name text, created_at timestamptz NOT NULL DEFAULT now(), ended_at timestamptz);
ALTER TABLE agent_sessions ADD COLUMN IF NOT EXISTS repo text;
ALTER TABLE agent_sessions ADD COLUMN IF NOT EXISTS title text;
CREATE INDEX IF NOT EXISTS agent_sessions_owner_idx ON agent_sessions (owner_sub, created_at DESC);
CREATE INDEX IF NOT EXISTS agent_sessions_status_idx ON agent_sessions (status);
CREATE TABLE IF NOT EXISTS session_events (id bigserial PRIMARY KEY, session_id text NOT NULL, seq int NOT NULL, ts timestamptz NOT NULL DEFAULT now(), kind text NOT NULL, data jsonb NOT NULL DEFAULT '{}');
CREATE UNIQUE INDEX IF NOT EXISTS session_events_seq_idx ON session_events (session_id, seq);
CREATE INDEX IF NOT EXISTS session_events_ts_idx ON session_events (ts);
CREATE TABLE IF NOT EXISTS audit (id bigserial PRIMARY KEY, ts timestamptz NOT NULL DEFAULT now(), action text NOT NULL, sub text, email text, role text, target text, detail jsonb, trace_id text);
CREATE INDEX IF NOT EXISTS audit_ts_idx ON audit (ts DESC);
`;

const ACTIVE = "('starting','running')";

const sessionRow = (r) => r && ({
  id: r.id, ownerSub: r.owner_sub, ownerEmail: r.owner_email, agent: r.agent, model: r.model,
  status: r.status, podName: r.pod_name, createdAt: r.created_at, endedAt: r.ended_at, repo: r.repo, title: r.title,
});

export function createStore(databaseUrl) {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on("error", () => {});
  const q = (text, params) => pool.query(text, params);

  let lockClient = null;
  const held = new Set();
  async function locker() {
    if (lockClient) return lockClient;
    const c = new pg.Client({ connectionString: databaseUrl });
    const drop = () => { if (lockClient === c) { lockClient = null; held.clear(); } };
    c.on("error", drop);
    c.on("end", drop);
    await c.connect();
    lockClient = c;
    return c;
  }

  // Run fn in one transaction holding a transaction-scoped advisory lock on key.
  async function locked(key, fn) {
    const c = await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("SELECT pg_advisory_xact_lock(hashtext($1))", [key]);
      const out = await fn(c);
      await c.query("COMMIT");
      return out;
    } catch (e) {
      await c.query("ROLLBACK").catch(() => {});
      throw e;
    } finally { c.release(); }
  }

  return {
    migrate: () => locked("canopy-migrate", (c) => c.query(SCHEMA)),
    ping: async () => { await q("SELECT 1"); return true; },

    async createWebSession({ sub, email, name, groups, expiresAt, refreshSealed = null }) {
      const token = randomBytes(32).toString("base64url");
      await q("INSERT INTO web_sessions (id_hash, sub, email, name, groups, expires_at, refresh_sealed) VALUES ($1,$2,$3,$4,$5,$6,$7)",
        [sha(token), sub, email, name, JSON.stringify(groups), expiresAt, refreshSealed]);
      return token;
    },
    async getWebSession(token) {
      if (!token) return null;
      const { rows } = await q("SELECT sub, email, name, groups, expires_at, refresh_sealed, groups_at FROM web_sessions WHERE id_hash=$1 AND expires_at > now()", [sha(token)]);
      const r = rows[0];
      return r ? { sub: r.sub, email: r.email, name: r.name, groups: r.groups, expiresAt: r.expires_at, refreshSealed: r.refresh_sealed, groupsAt: r.groups_at } : null;
    },
    // True for exactly one caller across replicas once the groups are older than maxAgeSec.
    async claimGroupsRefresh(token, maxAgeSec) {
      const { rowCount } = await q("UPDATE web_sessions SET groups_at=now() WHERE id_hash=$1 AND groups_at < now() - make_interval(secs => $2)", [sha(token), maxAgeSec]);
      return rowCount === 1;
    },
    async updateWebSessionGroups(token, { groups, refreshSealed }) {
      await q("UPDATE web_sessions SET groups=$2, refresh_sealed=$3, groups_at=now() WHERE id_hash=$1", [sha(token), JSON.stringify(groups), refreshSealed]);
    },
    async deleteWebSession(token) { if (token) await q("DELETE FROM web_sessions WHERE id_hash=$1", [sha(token)]); },

    async latestGroups(sub) {
      const { rows } = await q("SELECT groups FROM web_sessions WHERE sub=$1 ORDER BY created_at DESC LIMIT 1", [sub]);
      return rows[0]?.groups ?? null;
    },

    // Count and insert under one per-owner lock so replicas cannot both pass the limit. False when at the limit.
    createSessionIfUnderLimit({ id, ownerSub, ownerEmail, agent, model, status = "starting", repo = null, title = null }, limit) {
      return locked(`canopy-sessions:${ownerSub}`, async (c) => {
        const { rows } = await c.query(`SELECT count(*)::int AS n FROM agent_sessions WHERE owner_sub=$1 AND status IN ${ACTIVE}`, [ownerSub]);
        if (rows[0].n >= limit) return false;
        await c.query("INSERT INTO agent_sessions (id, owner_sub, owner_email, agent, model, status, repo, title) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
          [id, ownerSub, ownerEmail, agent, model ?? null, status, repo, title]);
        return true;
      });
    },
    async getSession(id) {
      const { rows } = await q("SELECT * FROM agent_sessions WHERE id=$1", [id]);
      return sessionRow(rows[0]);
    },
    async listSessions({ ownerSub } = {}) {
      const { rows } = ownerSub
        ? await q("SELECT * FROM agent_sessions WHERE owner_sub=$1 ORDER BY created_at DESC LIMIT 500", [ownerSub])
        : await q("SELECT * FROM agent_sessions ORDER BY created_at DESC LIMIT 500");
      return rows.map(sessionRow);
    },
    async setStatus(id, status, podName) {
      await q("UPDATE agent_sessions SET status=$2, pod_name=COALESCE($3, pod_name) WHERE id=$1", [id, status, podName ?? null]);
    },
    async end(id) {
      await q("UPDATE agent_sessions SET status='ended', ended_at=now() WHERE id=$1 AND status<>'ended'", [id]);
    },
    async listActive() {
      const { rows } = await q(`SELECT * FROM agent_sessions WHERE status = 'running'`);
      return rows.map(sessionRow);
    },
    // Rows a dead server left in 'starting': start() never outlives its readiness wait.
    async listStaleStarting(olderThanSec) {
      const { rows } = await q("SELECT * FROM agent_sessions WHERE status='starting' AND created_at < now() - make_interval(secs => $1)", [olderThanSec]);
      return rows.map(sessionRow);
    },

    async appendEvent(sessionId, event) {
      const { seq, ts, kind, ...data } = event;
      await q("INSERT INTO session_events (session_id, seq, ts, kind, data) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (session_id, seq) DO NOTHING",
        [sessionId, seq, ts ? new Date(ts) : new Date(), kind, JSON.stringify(data)]);
    },
    async events(sessionId, afterSeq = 0) {
      const { rows } = await q("SELECT seq, ts, kind, data FROM session_events WHERE session_id=$1 AND seq>$2 ORDER BY seq", [sessionId, afterSeq]);
      return rows.map((r) => ({ seq: r.seq, ts: r.ts, kind: r.kind, ...r.data }));
    },
    async lastSeq(sessionId) {
      const { rows } = await q("SELECT COALESCE(max(seq),0)::int AS n FROM session_events WHERE session_id=$1", [sessionId]);
      return rows[0].n;
    },

    async audit({ ts, action, sub, email, role, target, detail, traceId }) {
      await q("INSERT INTO audit (ts, action, sub, email, role, target, detail, trace_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
        [ts ? new Date(ts) : new Date(), action, sub ?? null, email ?? null, role ?? null, target ?? null, JSON.stringify(detail ?? {}), traceId ?? null]);
    },
    async listAudit(limit = 100) {
      const { rows } = await q("SELECT ts, action, sub, email, role, target, detail, trace_id FROM audit ORDER BY id DESC LIMIT $1", [limit]);
      return rows.map((r) => ({ ts: r.ts, action: r.action, sub: r.sub, email: r.email, role: r.role, target: r.target, detail: r.detail, traceId: r.trace_id }));
    },

    async prune({ auditDays, eventDays }) {
      await q("DELETE FROM audit WHERE ts < now() - make_interval(days => $1)", [auditDays]);
      await q("DELETE FROM session_events WHERE ts < now() - make_interval(days => $1)", [eventDays]);
      await q("DELETE FROM web_sessions WHERE expires_at < now()");
    },

    async tryFollowLock(sessionId) {
      if (held.has(sessionId)) return false;
      const c = await locker();
      const { rows } = await c.query("SELECT pg_try_advisory_lock(hashtext($1)) AS ok", [`canopy-follow:${sessionId}`]);
      if (rows[0].ok) held.add(sessionId);
      return rows[0].ok;
    },
    async releaseFollowLock(sessionId) {
      if (!held.delete(sessionId) || !lockClient) return;
      await lockClient.query("SELECT pg_advisory_unlock(hashtext($1))", [`canopy-follow:${sessionId}`]);
    },
    async withPruneLock(fn) {
      const c = await locker();
      const { rows } = await c.query("SELECT pg_try_advisory_lock(hashtext('canopy-prune')) AS ok");
      if (!rows[0].ok) return false;
      try { await fn(); } finally { await c.query("SELECT pg_advisory_unlock(hashtext('canopy-prune'))").catch(() => {}); }
      return true;
    },

    async close() {
      await lockClient?.end().catch(() => {});
      await pool.end();
    },
  };
}
