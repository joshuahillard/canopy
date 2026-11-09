import { readFileSync } from "node:fs";

const ROLE_NAMES = ["owner", "admin", "member", "viewer"];
const AGENT_NAMES = ["claude", "codex", "cursor"];

const isUrl = (v, protocols) => {
  try { return protocols.includes(new URL(v).protocol); } catch { return false; }
};
const nonEmpty = (v) => typeof v === "string" && v.trim() !== "";
const posInt = (v) => Number.isInteger(v) && v > 0;

export function loadConfig({ env = process.env, readFile = (p) => readFileSync(p, "utf8") } = {}) {
  const problems = [];
  const bad = (m) => problems.push(m);
  const path = env.CANOPY_TEAM_CONFIG || "/etc/canopy/team.json";
  let raw = {};
  try { raw = JSON.parse(readFile(path)); } catch (e) { bad(`CANOPY_TEAM_CONFIG ${path} unreadable: ${e.message}`); }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) { bad("team config must be a JSON object"); raw = {}; }

  for (const k of ["DATABASE_URL", "CANOPY_BUS_URL", "CANOPY_SESSION_SECRET", "OIDC_CLIENT_SECRET", "POD_NAMESPACE"]) {
    if (!nonEmpty(env[k])) bad(`${k} is required`);
  }
  if (nonEmpty(env.CANOPY_SESSION_SECRET) && env.CANOPY_SESSION_SECRET.length < 32) bad("CANOPY_SESSION_SECRET must be at least 32 characters");
  if (nonEmpty(env.CANOPY_BUS_URL) && !isUrl(env.CANOPY_BUS_URL, ["redis:", "rediss:"])) bad("CANOPY_BUS_URL must start with redis:// or rediss://");

  if (!isUrl(raw.publicUrl, ["http:", "https:"])) bad("publicUrl must be an absolute http(s) URL");
  const oidc = raw.oidc ?? {};
  if (!isUrl(oidc.issuer, ["http:", "https:"])) bad("oidc.issuer must be an absolute http(s) URL");
  if (!nonEmpty(oidc.clientId)) bad("oidc.clientId is required");
  const auth = raw.auth ?? {};
  const roleMap = auth.roleMap;
  if (!roleMap || typeof roleMap !== "object" || Array.isArray(roleMap) || Object.keys(roleMap).length === 0) bad("auth.roleMap must map at least one group to a role");
  else for (const [g, r] of Object.entries(roleMap)) if (!ROLE_NAMES.includes(r)) bad(`auth.roleMap["${g}"] has invalid role "${r}"`);
  if (auth.sessionHours !== undefined && !(typeof auth.sessionHours === "number" && auth.sessionHours > 0)) bad("auth.sessionHours must be a positive number");
  if (auth.groupsRefreshMinutes !== undefined && !(typeof auth.groupsRefreshMinutes === "number" && auth.groupsRefreshMinutes > 0)) bad("auth.groupsRefreshMinutes must be a positive number");

  const agents = raw.agents ?? {};
  for (const [name, a] of Object.entries(agents)) {
    if (!AGENT_NAMES.includes(name)) { bad(`agents.${name} is not one of ${AGENT_NAMES.join("|")}`); continue; }
    if (a?.enabled) {
      if (!nonEmpty(a.credentialsSecret)) bad(`agents.${name}.credentialsSecret is required when enabled`);
      if (!nonEmpty(a.image)) bad(`agents.${name}.image is required when enabled`);
      if (name !== "claude" && !nonEmpty(a.model)) bad(`agents.${name}.model is required when enabled`);
    }
  }
  const sandbox = raw.sandbox ?? {};
  if (sandbox.maxSessionsPerUser !== undefined && !posInt(sandbox.maxSessionsPerUser)) bad("sandbox.maxSessionsPerUser must be a positive integer");
  const audit = raw.audit ?? {};
  const events = raw.events ?? {};
  if (!posInt(audit.retentionDays)) bad("audit.retentionDays must be a positive integer");
  if (!posInt(events.retentionDays)) bad("events.retentionDays must be a positive integer");

  if (problems.length) throw new Error(`invalid team configuration: ${problems.join("; ")}`);

  return {
    publicUrl: raw.publicUrl.replace(/\/+$/, ""),
    oidc: {
      issuer: oidc.issuer,
      clientId: oidc.clientId,
      clientSecret: env.OIDC_CLIENT_SECRET,
      scopes: Array.isArray(oidc.scopes) && oidc.scopes.length ? oidc.scopes : ["openid", "profile", "email", "offline_access"],
      groupsClaim: oidc.groupsClaim || "groups",
    },
    auth: { roleMap, noGroupFallback: auth.noGroupFallback === true, sessionHours: auth.sessionHours ?? 8, groupsRefreshMinutes: auth.groupsRefreshMinutes ?? 15 },
    agents,
    sandbox: { ...sandbox, namespace: sandbox.namespace || env.POD_NAMESPACE, maxSessionsPerUser: sandbox.maxSessionsPerUser ?? 3 },
    audit: { retentionDays: audit.retentionDays, includePromptText: audit.includePromptText === true },
    events: { retentionDays: events.retentionDays },
    databaseUrl: env.DATABASE_URL,
    busUrl: env.CANOPY_BUS_URL,
    sessionSecret: env.CANOPY_SESSION_SECRET,
    port: Number(env.PORT) || 8080,
    namespace: env.POD_NAMESPACE,
  };
}
