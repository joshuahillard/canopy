import http from "node:http";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.mjs";
import { createOidc } from "./oidc.mjs";
import { createStore } from "./store.mjs";
import { createAudit } from "./audit.mjs";
import { createTeamApp } from "./app.mjs";
import { createTelemetry } from "../infra/otel.mjs";
import { createBus } from "../infra/redisBus.mjs";
import { createK8sClient } from "../sandbox/k8s.mjs";
import { createSandboxManager } from "../sandbox/manager.mjs";

let config;
try {
  config = loadConfig({ env: process.env });
} catch (e) {
  console.error(`canopy team: ${e.message}`);
  process.exit(1);
}

const telemetry = createTelemetry({ env: process.env, fetch, now: Date.now });
const store = createStore(config.databaseUrl);
await store.migrate();
const bus = await createBus(config.busUrl);
const oidc = createOidc({ ...config.oidc, redirectUri: `${config.publicUrl}/auth/callback`, fetch, now: Date.now });
const audit = createAudit({ store, telemetry, includePromptText: config.audit.includePromptText });

let app;
const sandbox = createSandboxManager({
  config,
  namespace: config.namespace,
  k8s: createK8sClient(),
  onEvent: (sessionId, event) => app.onSandboxEvent(sessionId, event).catch((e) => telemetry.log("ERROR", `event handling failed: ${e.message}`, { "canopy.session": sessionId })),
  log: (severity, body, attributes) => telemetry.log(severity, body, attributes),
});
const distDir = fileURLToPath(new URL("../../web/dist", import.meta.url));
app = createTeamApp({ config, store, bus, sandbox, telemetry, oidc, audit, distDir });

const server = http.createServer((req, res) => app.handler(req, res));
server.listen(config.port, () => console.log(`canopy team listening on ${config.port}`));

const every = (ms, fn) => setInterval(() => fn().catch((e) => telemetry.log("ERROR", e.message, {})), ms);
const adoptTimer = every(15_000, () => app.adopt());
const pruneTimer = every(3600_000, () => store.withPruneLock(() => store.prune({ auditDays: config.audit.retentionDays, eventDays: config.events.retentionDays })));
app.adopt().catch(() => {});

process.on("SIGTERM", async () => {
  clearInterval(adoptTimer);
  clearInterval(pruneTimer);
  server.close();
  server.closeIdleConnections?.();
  try {
    await telemetry.flush();
    await telemetry.shutdown();
    await bus.close();
    await store.close();
  } finally {
    process.exit(0);
  }
});
