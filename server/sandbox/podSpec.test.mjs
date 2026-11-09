import test from "node:test";
import assert from "node:assert/strict";
import { buildSessionPod } from "./podSpec.mjs";

const sandbox = {
  serviceAccount: "canopy-sandbox", runAsUser: 10001, runAsGroup: 10002, fsGroup: 10003, readOnlyRootFilesystem: true,
  resources: { requests: { cpu: "250m" }, limits: { cpu: "2", memory: "4Gi" } },
  workspaceSizeLimit: "10Gi", maxSessionMinutes: 240, runtimeClassName: "", nodeSelector: {}, tolerations: [], imagePullSecrets: [],
  proxyHost: "egress.svc", runnerPort: 7070, podLabels: { "app.kubernetes.io/instance": "canopy" },
};
const agentConfig = { image: "reg/sb:1", command: ["claude"], credentialsSecret: "canopy-claude", egressPort: 3128, permissionMode: "plan" };
const build = (over = {}) => buildSessionPod({ sessionId: "ABC-" + "x".repeat(60), agent: "claude", agentConfig, sandbox: { ...sandbox, ...over }, model: "m1", repo: "https://example.test/r.git" });

test("name, labels and lifecycle", () => {
  const p = build();
  assert.equal(p.metadata.name, "canopy-s-abc-" + "x".repeat(36));
  assert.equal(p.metadata.labels["app.kubernetes.io/name"], "canopy-sandbox");
  assert.equal(p.metadata.labels["canopy.dev/agent"], "claude");
  assert.equal(p.metadata.labels["app.kubernetes.io/instance"], "canopy");
  assert.equal(p.spec.restartPolicy, "Never");
  assert.equal(p.spec.activeDeadlineSeconds, 14400);
  assert.equal(p.spec.automountServiceAccountToken, false);
  assert.equal(p.spec.enableServiceLinks, false);
  assert.equal(p.spec.serviceAccountName, "canopy-sandbox");
});

test("security context", () => {
  const p = build();
  assert.deepEqual(p.spec.securityContext, { runAsNonRoot: true, runAsUser: 10001, runAsGroup: 10002, fsGroup: 10003, seccompProfile: { type: "RuntimeDefault" } });
  const c = p.spec.containers[0];
  assert.equal(c.securityContext.allowPrivilegeEscalation, false);
  assert.equal(c.securityContext.readOnlyRootFilesystem, true);
  assert.deepEqual(c.securityContext.capabilities, { drop: ["ALL"] });
  assert.equal(build({ readOnlyRootFilesystem: false }).spec.containers[0].securityContext.readOnlyRootFilesystem, false);
});

test("env, envFrom, port, probe, limits and volumes", () => {
  const c = build().spec.containers[0];
  const env = Object.fromEntries(c.env.map((e) => [e.name, e.value]));
  for (const k of ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy"]) assert.equal(env[k], "http://egress.svc:3128");
  assert.equal(env.NO_PROXY, "localhost,127.0.0.1");
  assert.equal(env.no_proxy, "localhost,127.0.0.1");
  assert.equal(env.HOME, "/home/agent");
  assert.equal(env.CANOPY_RUNNER_TOKEN_FILE, "/var/run/canopy/token");
  assert.equal(env.CANOPY_RUNNER_TOKEN, undefined);
  assert.equal(env.CANOPY_AGENT, "claude");
  assert.equal(env.CANOPY_AGENT_COMMAND, '["claude"]');
  assert.equal(env.CANOPY_MODEL, "m1");
  assert.equal(env.CANOPY_PERMISSION_MODE, "plan");
  assert.equal(env.CANOPY_REPO_URL, "https://example.test/r.git");
  assert.deepEqual(c.envFrom, [{ secretRef: { name: "canopy-claude", optional: false } }]);
  assert.deepEqual(c.command, ["node", "/app/server/sandbox/runner.mjs"]);
  assert.equal(c.image, "reg/sb:1");
  assert.equal(c.ports[0].containerPort, 7070);
  assert.deepEqual(c.readinessProbe.httpGet, { path: "/healthz", port: 7070 });
  assert.equal(c.resources.limits.memory, "4Gi");
  const vols = build().spec.volumes;
  assert.equal(vols.find((v) => v.name === "workspace").emptyDir.sizeLimit, "10Gi");
  assert.deepEqual(c.volumeMounts.map((m) => m.mountPath), ["/workspace", "/tmp", "/home/agent", "/var/run/canopy"]);
  assert.deepEqual(vols.find((v) => v.name === "runner-token").secret, { secretName: "canopy-s-abc-" + "x".repeat(36) + "-token", defaultMode: 0o440 });
});

test("optional fields omitted when empty and present when set", () => {
  const p = build();
  for (const k of ["runtimeClassName", "nodeSelector", "tolerations", "imagePullSecrets"]) assert.ok(!(k in p.spec), k);
  const q = build({ runtimeClassName: "gvisor", nodeSelector: { pool: "sb" }, tolerations: [{ key: "sb" }], imagePullSecrets: [{ name: "pull" }] });
  assert.equal(q.spec.runtimeClassName, "gvisor");
  assert.deepEqual(q.spec.nodeSelector, { pool: "sb" });
  assert.deepEqual(q.spec.tolerations, [{ key: "sb" }]);
  assert.deepEqual(q.spec.imagePullSecrets, [{ name: "pull" }]);
});
