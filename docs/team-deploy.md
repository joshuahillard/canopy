# Team deployment (option 3)

Canopy option 3 is a self-hosted, multi-user deployment on Kubernetes. One team server serves many signed-in users, and each agent session runs in its own sandboxed pod. It is organization-neutral: every choice that differs between organizations is a Helm value or an env var, and nothing in the chart or code names a company, cloud or identity provider.

The desktop app and the local server (`server/server.mjs`) do not change. The team server is a separate entry point, `node server/team/main.mjs`.

## Spec items

From the 2026-11-08 options chat (option 3 table and the "what this PC can build" list), Forest (`docs/forest.md`) and the 2026-11-08 build request.

| ID | Item | Source |
|---|---|---|
| S1 | Helm chart and container images, nothing tied to one cloud | options chat |
| S2 | Postgres from `DATABASE_URL` | options chat |
| S3 | Message bus from a URL (Redis protocol) for live updates across replicas | options chat |
| S4 | Secrets reach the pods through env vars from an existing Kubernetes Secret; the chart never renders a secret value | options chat, request 2 |
| S5 | OIDC sign-in with any provider; roles from groups | options chat, request 3 |
| S6 | OpenTelemetry traces, logs and metrics through the standard `OTEL_*` env vars | options chat, request 6 |
| S7 | Agent pods have no outbound network by default; the organization's allowlist decides what they reach | options chat, request 4 |
| S8 | One pod per agent session with its own disk; optional repo clone at start | option 3 table, request 4 |
| S9 | Agent credentials come from existing Secrets only | option 3 table, request 5 |
| S10 | API holds no state of its own: sessions, events and audit go to Postgres, live updates go through the bus | option 3 table |
| S11 | Roles reuse Forest's names: owner, admin, member, viewer | Forest |
| S12 | Running agents needs its own permission per user (role check on start and prompt) | option 3 table |
| S13 | Local-only features (terminal, open in Explorer, folder picker, transcript tailer, vault) are not part of the team server | option 3 table |
| S14 | Audit log and retention settings | Forest later phase 4, request 7 |
| S15 | Per-agent enable switch | request 5 |
| S16 | Fail-fast validation of required values (schema plus template checks plus server startup checks) | request 1 |
| S17 | README with the organization overlay and a security review checklist | request 8 |

Not in this build: the web UI on the team server (the API is complete; the existing web app still targets the local server), per-user agent credentials (credentials are per agent, set by the organization), answering agent permission prompts from the UI (sandbox sessions run in the permission mode set per agent), and Forest's plans and comments on the team server.

## Pieces

| Folder | Piece |
|---|---|
| `server/team/` | Team server: config, OIDC, roles, Postgres store, audit, HTTP routes, entry point |
| `server/infra/` | OTLP/HTTP JSON exporter (`otel.mjs`) and Redis pub/sub client (`redisBus.mjs`), Node built-ins only |
| `server/sandbox/` | Kubernetes API client, session pod spec, sandbox manager, in-pod runner, egress proxy |
| `deploy/docker/` | `Dockerfile` (team server and egress proxy) and `Dockerfile.sandbox` (runner plus agent CLIs) |
| `deploy/helm/` | Chart `canopy`, `values.schema.json`, example values, `check.sh`, README |
| `deploy/cluster-test/` | k3d cluster test with Dex, Postgres, Redis and an OTel collector |

New npm dependency: `pg` (Postgres client). Everything else uses Node built-ins.

## Configuration contract

### Env vars on the team server

| Env | From | Required |
|---|---|---|
| `CANOPY_TEAM_CONFIG` | path of the rendered `team.json` (ConfigMap), default `/etc/canopy/team.json` | yes |
| `DATABASE_URL` | existing Secret | yes |
| `CANOPY_BUS_URL` | existing Secret, `redis://` or `rediss://` | yes |
| `CANOPY_SESSION_SECRET` | existing Secret, at least 32 chars; signs the short-lived login cookie | yes |
| `OIDC_CLIENT_SECRET` | existing Secret | yes |
| `POD_NAMESPACE` | downward API | yes |
| `PORT` | chart, default 8080 | no |
| `OTEL_SDK_DISABLED`, `OTEL_SERVICE_NAME`, `OTEL_RESOURCE_ATTRIBUTES`, `OTEL_EXPORTER_OTLP_ENDPOINT`, `OTEL_EXPORTER_OTLP_PROTOCOL`, `OTEL_EXPORTER_OTLP_HEADERS`, `OTEL_EXPORTER_OTLP_{TRACES,LOGS,METRICS}_ENDPOINT`, `OTEL_{TRACES,LOGS,METRICS}_EXPORTER`, `OTEL_BSP_SCHEDULE_DELAY`, `OTEL_METRIC_EXPORT_INTERVAL` | chart | no |

The server exits with a non-zero code and one line naming every missing or invalid setting when any required value is absent.

### `team.json` (rendered by the chart from values)

```json
{
  "publicUrl": "https://canopy.example.internal",
  "oidc": { "issuer": "https://idp.example.internal", "clientId": "canopy", "scopes": ["openid", "profile", "email", "groups", "offline_access"], "groupsClaim": "groups" },
  "auth": { "roleMap": { "canopy-admins": "admin", "canopy-devs": "member" }, "noGroupFallback": false, "sessionHours": 8, "groupsRefreshMinutes": 15 },
  "agents": {
    "claude": { "enabled": true, "image": "registry/canopy-sandbox:0.4.0", "command": ["claude"], "credentialsSecret": "canopy-claude", "egressPort": 3128, "permissionMode": "bypassPermissions" },
    "codex": { "enabled": false, "image": "...", "command": ["codex"], "credentialsSecret": "", "egressPort": 3129, "permissionMode": "bypassPermissions" },
    "cursor": { "enabled": false, "image": "...", "command": ["cursor-agent"], "credentialsSecret": "", "egressPort": 3130, "permissionMode": "bypassPermissions" }
  },
  "sandbox": {
    "namespace": "canopy", "serviceAccount": "canopy-sandbox", "runAsUser": 10001, "readOnlyRootFilesystem": true,
    "resources": { "requests": { "cpu": "250m", "memory": "512Mi" }, "limits": { "cpu": "2", "memory": "4Gi", "ephemeral-storage": "12Gi" } },
    "workspaceSizeLimit": "10Gi", "maxSessionMinutes": 240, "maxSessionsPerUser": 3, "runtimeClassName": "",
    "nodeSelector": {}, "tolerations": [], "imagePullSecrets": [],
    "proxyHost": "canopy-egress.canopy.svc.cluster.local", "runnerPort": 7070,
    "podLabels": { "app.kubernetes.io/instance": "canopy" }
  },
  "audit": { "retentionDays": 90, "includePromptText": false },
  "events": { "retentionDays": 30 }
}
```

### `egress.json` (rendered by the chart for the egress proxy)

```json
{ "listeners": [ { "agent": "claude", "port": 3128, "allowHosts": ["api.example.com", "*.example.com"], "allowPrivateHosts": ["git.example.internal"], "allowPorts": [443] } ] }
```

One listener per enabled agent. `*.example.com` matches any subdomain, not the apex. Hosts are matched case-insensitively after trimming a trailing dot. An empty `allowHosts` denies everything. The proxy resolves each allowed name once and dials that address. A name in `allowHosts` is denied if any of its addresses is private, loopback, link-local, CGNAT, multicast or reserved; names in `allowPrivateHosts` may resolve to those.

## Roles

Order, highest first: `owner`, `admin`, `member`, `viewer`.

| Action | owner | admin | member | viewer |
|---|---|---|---|---|
| Sign in, read `/api/me` and `/api/agents` | yes | yes | yes | yes |
| Start a session, send a prompt, stop own session | yes | yes | yes | no |
| Read own sessions | yes | yes | yes | yes |
| Read and stop every session | yes | yes | no | no |
| Read the audit log | yes | yes | no | no |

- A user's role is the highest role among their groups that appear in `auth.roleMap`.
- A user in no mapped group gets no role and no access (403 at sign-in, no session created), unless `auth.noGroupFallback` is true, which gives them `viewer`.
- On every request the server loads the signed-in session from Postgres and recomputes the role from the stored groups claim (taken from the verified ID token at sign-in) with the current role map. It ignores any role or group in headers, query or body.
- A role-map change takes effect on the next request. A group change at the provider takes effect within `auth.groupsRefreshMinutes`: the server redeems the stored refresh token (AES-256-GCM sealed under a key derived from the session secret, one replica per session per interval) and replaces the groups with those in the new ID token. A refusal from the provider ends the session and writes `auth.refresh_denied`; a role change writes `auth.role_changed`; an unreachable provider keeps the current groups until the next try. A timeout, a rate limit or a server error from the provider counts as unreachable (Dex does this for a deleted local user), so revoke the user's tokens at the provider to end their sessions. Without a refresh token, groups come from sign-in and `auth.sessionHours` bounds how long a change takes.

## HTTP API (team server)

All `/api/*` routes need the `canopy_session` cookie (401 without one, 403 when the role is missing or too low). POST routes need `content-type: application/json`. A request whose `Origin` header differs from `publicUrl`'s origin gets 403.

| Route | Result |
|---|---|
| `GET /healthz` | 200 `{ ok: true }`, no auth |
| `GET /readyz` | 200 when Postgres answers, else 503 |
| `GET /auth/login?next=/path` | 302 to the provider's authorize URL (code flow, PKCE S256, state, nonce in a signed 10-minute cookie) |
| `GET /auth/callback?code&state` | Verifies the ID token (signature from JWKS, `iss`, `aud`, `exp`, `nonce`). No role: 403 `{ error: "no access" }`. Else creates the session, sets `canopy_session` (HttpOnly, SameSite=Lax, Path=/, Secure when `publicUrl` is https) and 302s to `next` (same-origin paths only, default `/`) |
| `POST /auth/logout` | Deletes the session, clears the cookie |
| `GET /api/me` | `{ sub, email, name, groups, role, can: { startSession, readAllSessions, readAudit } }` |
| `GET /api/agents` | `[{ name, enabled }]` |
| `POST /api/sessions` `{ agent, prompt, model?, repo? }` | 201 `{ id, agent, status, podName }`. 403 `{ error: "agent disabled by policy" }` when the agent is off; no pod is created. 429 over `maxSessionsPerUser` active sessions. 400 on bad input (`repo` must be an https URL) |
| `GET /api/sessions` | Own sessions; owner and admin see all |
| `GET /api/sessions/:id` | Session plus its events; owner of the session, admin or owner |
| `POST /api/sessions/:id/prompt` `{ text }` | 202 |
| `DELETE /api/sessions/:id` | Stops the pod, 200 |
| `GET /api/sessions/:id/stream` | SSE: `event` messages with each new session event, fed from the bus so any replica can serve it |
| `GET /api/audit?limit=100` | Newest audit rows, admin and owner only |

## Audit

Each of these writes one JSON line to stdout, one row in the `audit` table and one OTel log record:

`auth.sign_in`, `auth.sign_in_denied`, `auth.role_changed`, `auth.refresh_denied`, `session.start`, `session.start_denied`, `session.prompt`, `session.tool`, `session.stop`.

```json
{"ts":"2026-11-08T23:00:00.000Z","type":"audit","action":"session.start","user":"bob@example.test","sub":"...","role":"member","target":"<session id>","detail":{"agent":"claude"},"traceId":"..."}
```

`session.prompt` logs the prompt length and its sha256; the text itself only when `audit.includePromptText` is true. `session.tool` logs the tool name only. A job on each replica deletes audit rows older than `audit.retentionDays` and session events older than `events.retentionDays` once an hour (a Postgres advisory lock keeps it to one replica at a time).

## Postgres tables (created at startup if missing)

- `web_sessions (id_hash text primary key, sub text, email text, name text, groups jsonb, created_at timestamptz, expires_at timestamptz)`; the cookie holds 32 random bytes, only the sha256 is stored.
- `agent_sessions (id text primary key, owner_sub text, owner_email text, agent text, model text, status text, pod_name text, created_at timestamptz, ended_at timestamptz)`.
- `session_events (id bigserial primary key, session_id text, seq int, ts timestamptz, kind text, data jsonb)`.
- `audit (id bigserial primary key, ts timestamptz, action text, sub text, email text, role text, target text, detail jsonb, trace_id text)`.

## Sandbox

- One pod per session, created by the team server through the Kubernetes API with its own service account (Role: pods create, get, list, watch, delete in the sandbox namespace).
- Pod: `restartPolicy: Never`, `automountServiceAccountToken: false`, `enableServiceLinks: false`, `activeDeadlineSeconds` from `maxSessionMinutes`, `runAsNonRoot`, `runAsUser`/`runAsGroup`/`fsGroup` from values, `seccompProfile: RuntimeDefault`, `allowPrivilegeEscalation: false`, all capabilities dropped, read-only root filesystem when the value says so, `emptyDir` mounts at `/workspace` (size limit), `/tmp` and `/home/agent` (`HOME`), resource requests and limits from values, optional `runtimeClassName`, node selector and tolerations.
- Labels: `app.kubernetes.io/name: canopy-sandbox`, `canopy.dev/agent: <agent>`, `canopy.dev/session: <id>`, plus `sandbox.podLabels`.
- Env: `HTTPS_PROXY` and `HTTP_PROXY` = `http://<proxyHost>:<egressPort>`, `NO_PROXY=localhost,127.0.0.1`, `CANOPY_RUNNER_TOKEN_FILE=/var/run/canopy/token`, `CANOPY_AGENT`, `CANOPY_AGENT_COMMAND` (JSON array), `CANOPY_MODEL`, `CANOPY_PERMISSION_MODE`, `CANOPY_REPO_URL`. The runner token is an HMAC of the session id under the session secret, so any replica can compute it. It is never in the pod spec: the manager creates a Secret `<pod>-token` right after the pod, owned by the pod so Kubernetes deletes it with the pod, and the pod mounts it read-only at `/var/run/canopy`. The team server's Role can create Secrets in the sandbox namespace but cannot read them. The agent's credentials come in through `envFrom: secretRef` of `credentialsSecret`; every key in that Secret becomes an env var in that agent's pods only.
- Runner (`server/sandbox/runner.mjs`, in the pod): HTTP on `runnerPort`. `GET /healthz` (no auth, readiness probe). With `authorization: Bearer <token>`: `POST /prompt { text }` 202, `GET /events?after=<seq>` NDJSON stream of `{ seq, ts, kind, ... }` where kind is `text`, `tool` (`name`), `result`, `error`, `exit` or `status`. It clones `CANOPY_REPO_URL` into `/workspace` before the first prompt when set.
- Network: NetworkPolicy on sandbox pods denies all ingress except from team server pods on `runnerPort`, and denies all egress except DNS and the agent's own egress proxy port. The egress proxy forwards only to hosts in that agent's `allowHosts` and ports in `allowPorts`, and logs one JSON line per allow or deny.

## Telemetry

`server/infra/otel.mjs` exports OTLP/HTTP JSON to `OTEL_EXPORTER_OTLP_ENDPOINT` + `/v1/traces`, `/v1/logs`, `/v1/metrics` (or the per-signal endpoints). Any other `OTEL_EXPORTER_OTLP_PROTOCOL` than `http/json` is a startup error. One server span per HTTP request (`http.request.method`, `http.route`, `http.response.status_code`), W3C `traceparent` read from the request, child spans for session start. Metrics: `canopy.http.requests` (counter), `canopy.http.duration` (histogram, ms), `canopy.sessions.started` (counter, `agent`), `canopy.audit.events` (counter, `action`).
