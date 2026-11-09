# Canopy team deployment chart

This chart installs the Canopy team server, a per-agent egress proxy, and the Kubernetes objects that let the server start one sandboxed pod per agent session. The full contract is in `docs/team-deploy.md`.

The chart takes no secret values. It only names Secrets that already exist, and it renders no `kind: Secret`.

## Install

1. Build and push the images. Build context is the repo root.

   ```
   docker build -f deploy/docker/Dockerfile -t registry.example.internal/canopy-team:0.4.0 .
   docker build -f deploy/docker/Dockerfile.sandbox -t registry.example.internal/canopy-sandbox:0.4.0 .
   ```

   To include only some agent CLIs, pass `--build-arg AGENT_CLIS="claude"`.

2. Create the namespaces.

   ```
   kubectl create namespace canopy
   kubectl create namespace canopy-sandboxes
   ```

3. Create the Secrets yourself. The chart never creates them.

   ```
   kubectl -n canopy create secret generic canopy-server \
     --from-literal=DATABASE_URL='postgres://user:password@db.example.internal:5432/canopy' \
     --from-literal=BUS_URL='rediss://bus.example.internal:6379' \
     --from-literal=SESSION_SECRET="$(openssl rand -base64 48)"
   kubectl -n canopy create secret generic canopy-oidc \
     --from-literal=client-secret='<oidc client secret>'
   # One Secret per enabled agent, in the sandbox namespace. Every key becomes an env var in that agent's pods.
   kubectl -n canopy-sandboxes create secret generic canopy-claude \
     --from-literal=ANTHROPIC_API_KEY='<key>'
   # Pull Secrets named in imagePullSecrets must exist in both namespaces, since session pods pull in the sandbox namespace.
   kubectl -n canopy create secret docker-registry registry-pull --docker-server=registry.example.internal \
     --docker-username='<user>' --docker-password='<password>'
   kubectl -n canopy-sandboxes create secret docker-registry registry-pull --docker-server=registry.example.internal \
     --docker-username='<user>' --docker-password='<password>'
   ```

4. Copy `canopy/examples/values-example.yaml`, set your values, and install.

   ```
   helm install canopy deploy/helm/canopy -n canopy -f my-values.yaml
   ```

5. Validate the chart and overlay any time with `bash deploy/helm/check.sh`.

The chart fails fast. A missing required value stops `helm install` with one message, and the server exits at startup naming every missing setting.

## Organization overlay

Every value an organization must set or review. Everything else keeps the chart default.

| Key | What it is | Required or default | Example |
|---|---|---|---|
| `publicUrl` | URL users open; must start with http:// or https:// | Required | `https://canopy.example.internal` |
| `image.repository`, `image.tag` | Team server and egress proxy image | `canopy-team`; tag defaults to the chart appVersion | `registry.example.internal/canopy-team` |
| `imagePullSecrets` | Pull Secrets for the images | `[]` | `[{name: registry-pull}]` |
| `replicaCount` | Team server replicas | `2` | `2` |
| `existingSecret` | Existing Secret with the database URL, bus URL and session secret | Required | `canopy-server` |
| `secretKeys.*` | Key names inside that Secret | `DATABASE_URL`, `BUS_URL`, `SESSION_SECRET` | `DATABASE_URL` |
| `oidc.issuer` | OpenID Connect issuer URL | Required | `https://idp.example.internal` |
| `oidc.clientId` | OIDC client id | Required | `canopy` |
| `oidc.existingSecret`, `oidc.clientSecretKey` | Existing Secret and key holding the client secret | Required; key `client-secret` | `canopy-oidc` |
| `oidc.scopes`, `oidc.groupsClaim` | Scopes requested and the token claim that lists groups. Keep `offline_access` (or the provider's equivalent) so group changes apply during a session | `[openid, profile, email, groups, offline_access]`, `groups` | `groups` |
| `auth.roleMap` | Group name to role (owner, admin, member, viewer) | Required, at least one entry | `canopy-devs: member` |
| `auth.noGroupFallback` | Give users in no mapped group the viewer role | `false` | `false` |
| `auth.sessionHours` | Sign-in lifetime | `8` | `8` |
| `auth.groupsRefreshMinutes` | How often the server re-reads a signed-in user's groups from the provider | `15` | `15` |
| `agents.<agent>.enabled` | Turn an agent on (claude, codex, cursor) | `false` for all | `true` |
| `agents.<agent>.credentials.existingSecret` | Existing Secret in the sandbox namespace with that agent's credentials | Required when enabled | `canopy-claude` |
| `agents.<agent>.egress.allowHosts` | Hosts that agent's pods may reach; `*.x` matches subdomains only | `[]` (deny everything) | `[api.example.com]` |
| `agents.<agent>.egress.allowPrivateHosts` | Hosts that agent's pods may reach at a private, loopback, link-local or cluster address (internal Git or package mirrors). A name in `allowHosts` that resolves to such an address is denied | `[]` | `[git.example.internal]` |
| `agents.<agent>.egress.allowPorts`, `egress.port` | Allowed destination ports; proxy listener port (unique per agent) | `[443]`; 3128, 3129, 3130 | `[443]` |
| `agents.<agent>.permissionMode` | Permission mode the agent runs in | `bypassPermissions` | `bypassPermissions` |
| `agents.<agent>.model` | Default model when a session does not name one; empty uses the CLI default | empty | an approved model id |
| `agents.<agent>.image`, `command` | Override the sandbox image or CLI command | Sandbox image; `claude`, `codex`, `cursor-agent` | default |
| `sandbox.namespace` | Namespace for session pods | Release namespace | `canopy-sandboxes` |
| `sandbox.image.repository`, `tag` | Sandbox image | `canopy-sandbox`; tag defaults to appVersion | `registry.example.internal/canopy-sandbox` |
| `sandbox.resources`, `workspaceSizeLimit` | Per-pod requests, limits and workspace disk | 250m/512Mi to 2/4Gi, 12Gi disk; 10Gi | defaults |
| `sandbox.maxSessionMinutes`, `maxSessionsPerUser` | Pod deadline and concurrent sessions per user | `240`, `3` | `240`, `2` |
| `sandbox.runtimeClassName` | Optional isolation runtime class | empty | an installed class name |
| `sandbox.nodeSelector`, `tolerations` | Where session pods run | empty | `{pool: agents}` |
| `sandbox.runAsUser`, `readOnlyRootFilesystem`, `runnerPort` | Pod identity, root filesystem, runner port | `10001`, `true`, `7070` | defaults |
| `egressProxy.replicaCount`, `resources` | Egress proxy size | `1` | `2` |
| `networkPolicy.enabled` | Render the NetworkPolicies | `true` | `true` |
| `networkPolicy.dns.*` | Selectors and ports for cluster DNS | kube-system, `k8s-app: kube-dns`, port 53 | match your cluster DNS |
| `audit.retentionDays`, `audit.includePromptText` | Audit row retention; store prompt text | `90`, `false` | `90`, `false` |
| `events.retentionDays` | Session event retention | `30` | `30` |
| `otel.enabled`, `otel.endpoint` | Send telemetry; OTLP/HTTP endpoint | `true`; endpoint required when enabled | `http://collector.example.internal:4318` |
| `otel.serviceName`, `resourceAttributes` | Service name and extra resource attributes | `canopy`; `{}` | `deployment.environment: prod` |
| `otel.headers.existingSecret`, `key` | Existing Secret holding `OTEL_EXPORTER_OTLP_HEADERS` | empty | `canopy-otel`, `headers` |
| `otel.metricExportIntervalMs` | Metric export interval | `60000` | `60000` |
| `service.*`, `ingress.*` | Service type and port; optional Ingress class, host, TLS Secret, annotations | ClusterIP 80; Ingress off | `canopy.example.internal` |
| `resources`, `podAnnotations`, `nodeSelector`, `tolerations`, `affinity` | Team server pod settings | defaults | |
| `nameOverride`, `fullnameOverride` | Resource name overrides | empty (release name) | `canopy` |

## Security review checklist

### Which AI vendors get source code

Only the vendors of the agents an organization turns on. Every agent is off by default (`agents.<agent>.enabled: false`). An enabled agent reaches its vendor only through its own egress proxy listener, and only to the hosts in that agent's `allowHosts`. An agent that is off cannot start a session (the API returns 403) and no pod is created.

### Egress allowlist

Sandbox pods have no outbound network by default. Two layers enforce it. The egress proxy forwards only to hosts in the agent's `allowHosts` and ports in `allowPorts`, and logs one JSON line per allow or deny. It resolves each name once and dials that address. A name in `allowHosts` is denied when any address it resolves to is private, loopback, link-local, CGNAT, multicast or reserved, which covers RFC 1918 pod and service ranges; only names in `allowPrivateHosts` may reach those. If the cluster's pod or service range uses public addresses, add a NetworkPolicy on the egress proxy that denies them. A NetworkPolicy on sandbox pods denies all egress except DNS (selectors and ports from `networkPolicy.dns`) and the agent's own proxy port. Each agent has its own listener and its own list. An empty list denies everything. The policy only works when the cluster network plugin enforces NetworkPolicy; confirm that before go-live.

### Where secrets live

Only in existing Kubernetes Secrets that the organization creates. The chart reads these keys by name: `DATABASE_URL`, `BUS_URL` and `SESSION_SECRET` (names set by `secretKeys`) from `existingSecret`; the OIDC client secret from `oidc.existingSecret`; optional OTLP headers from `otel.headers.existingSecret`; agent credentials from each agent's `credentials.existingSecret`. Nothing secret is in values files or rendered manifests. The per-session runner token is derived from `SESSION_SECRET` and the session id, and reaches the session pod as a file from a Secret the pod owns, so it is deleted with the pod and never appears in the pod spec. The team server may create Secrets in the sandbox namespace but cannot read them through the Secret API. It can create pods there, and a pod can mount a Secret, so treat the team server's service account as able to reach every Secret in the sandbox namespace and keep only sandbox Secrets there.

### How roles map

The server reads the groups claim (`oidc.groupsClaim`) from the verified ID token at sign-in and maps groups through `auth.roleMap`. The highest role among a user's groups wins (owner, admin, member, viewer). A user in no mapped group gets no access, unless `auth.noGroupFallback` is true, which gives viewer. The role is recomputed from the stored groups on every request with the current map. Every `auth.groupsRefreshMinutes` the server uses the provider's refresh token to get a new ID token and replaces the stored groups, so a group change or removal at the provider applies within that interval without a new sign-in. If the provider refuses the refresh (user disabled, token revoked), the session ends. If the provider cannot be reached, times out, rate limits the server or answers with a server error, the current groups stay until the next try, so revoke a user's tokens at the provider to end their sessions. The refresh token is stored in Postgres encrypted with a key derived from `SESSION_SECRET`. A provider that issues no refresh token falls back to groups from sign-in, bounded by `auth.sessionHours`. The client cannot send a role: role and group headers, query values and body fields are ignored.

### Who approves

The organization's own change approval process covers the overlay. Roles for who may edit `auth.roleMap` and `agents`: [placeholder for the organization's approver]. Review any change to those two blocks the same way as an access change.

### Data retention

`audit.retentionDays` (default 90) and `events.retentionDays` (default 30) are enforced by an hourly job. An audit row holds the time, action, user, role, target, a small detail object and the trace id. Prompt text is off by default; the row holds the prompt length and its sha256. `audit.includePromptText: true` stores the text. The agent workspace is an emptyDir and is deleted with the pod. Telemetry retention belongs to the OpenTelemetry collector and its backend, not to Canopy.

### Sandbox isolation

Each session runs in its own pod: non-root user, read-only root filesystem, all capabilities dropped, no privilege escalation, seccomp RuntimeDefault, no service account token, CPU, memory and disk limits, and an `activeDeadlineSeconds` set from `maxSessionMinutes`. Set `sandbox.runtimeClassName` for a stronger runtime boundary when the cluster offers one.

### Permission mode

Sandbox sessions run in the mode set per agent (`permissionMode`, default `bypassPermissions`). The network allowlist, the limits and the pod boundary are the controls, because prompts cannot be answered from the team UI in this release.
