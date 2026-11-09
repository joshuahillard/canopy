// Runs the real team app (server/team/app.mjs) over web/dist with an in-memory store, a sign-in that skips the
// identity provider, and a sandbox that replays a short scripted turn. For e2e specs and screenshots only.
// Standalone: node e2e/teamHarness.mjs [port] [user]
import http from "node:http";
import { fileURLToPath } from "node:url";
import { createTeamApp } from "../server/team/app.mjs";
import { createAudit } from "../server/team/audit.mjs";
import { memoryStore } from "../server/team/memoryStore.mjs";

export const USERS = {
  alice: { sub: "s-alice", email: "alice@team.test", name: "Alice Admin", groups: ["canopy-admins"] },
  bob: { sub: "s-bob", email: "bob@team.test", name: "Bob Member", groups: ["canopy-devs"] },
  vic: { sub: "s-vic", email: "vic@team.test", name: "Vic Viewer", groups: ["canopy-viewers"] },
};

export async function startTeamHarness({ port = 0, user = "alice", delayMs = 150, agents = { claude: { enabled: true }, codex: { enabled: true }, cursor: { enabled: false } } } = {}) {
  const clock = { get t() { return Date.now(); } };
  const store = memoryStore(clock);
  const subs = [];
  const bus = { publish: async (_c, m) => subs.forEach((f) => f(m)), subscribe: async (_c, f) => { subs.push(f); } };
  const telemetry = { startSpan: () => ({ setAttribute() {}, setStatus() {}, end() {} }), log() {}, counter: () => ({ add() {} }), histogram: () => ({ record() {} }) };
  const audit = createAudit({ store, telemetry, out: { write() {} } });
  const seqs = new Map();
  const emit = (id, ev) => {
    const seq = (seqs.get(id) ?? 0) + 1;
    seqs.set(id, seq);
    return app.onSandboxEvent(id, { seq, ts: new Date().toISOString(), ...ev });
  };
  const turn = async (id, text) => {
    const steps = [
      { kind: "user", text },
      { kind: "status", status: "running" },
      { kind: "text", text: "I'll look at the login handler first." },
      { kind: "tool", name: "Read", input: { file_path: "src/auth/login.ts" } },
      { kind: "tool", name: "Bash", input: { command: "npm test -- auth" } },
      { kind: "text", text: "The session cookie was set without `Secure`. I fixed it and the auth tests pass." },
      { kind: "result", text: "done" },
      { kind: "status", status: "idle" },
    ];
    for (const ev of steps) { await new Promise((r) => setTimeout(r, delayMs)); await emit(id, ev); }
  };
  const sandbox = {
    async start({ sessionId, prompt }) { void turn(sessionId, prompt); return { podName: `canopy-${sessionId.slice(0, 8)}` }; },
    follow() {}, following: () => true,
    async prompt(id, text) { void turn(id, text); },
    async stop(id) { await emit(id, { kind: "status", status: "ended" }); },
  };
  let base;
  const oidc = {
    authorizeUrl: async ({ state }) => `${base}/auth/callback?code=${harness.user}&state=${state}`,
    exchange: async (code) => ({ id_token: code }),
    verifyIdToken: async (t) => USERS[t],
  };
  const config = {
    publicUrl: "http://127.0.0.1", sessionSecret: "h".repeat(40),
    auth: { roleMap: { "canopy-admins": "admin", "canopy-devs": "member", "canopy-viewers": "viewer" }, noGroupFallback: false, sessionHours: 8, groupsRefreshMinutes: 15 },
    agents,
    sandbox: { maxSessionsPerUser: 5 },
  };
  const server = http.createServer((req, res) => app.handler(req, res));
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
  config.publicUrl = base;
  const distDir = fileURLToPath(new URL("../web/dist", import.meta.url));
  const app = createTeamApp({ config, store, bus, sandbox, telemetry, oidc, audit, distDir });
  const harness = { base, store, user, close: () => { server.closeAllConnections(); return new Promise((r) => server.close(r)); } };
  return harness;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const h = await startTeamHarness({ port: Number(process.argv[2]) || 8793, user: process.argv[3] || "alice" });
  console.log(`team harness on ${h.base}`);
}
