export const podNameFor = (sessionId) => `canopy-s-${String(sessionId).toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 40)}`;

export const TOKEN_DIR = "/var/run/canopy";
export const tokenSecretFor = (sessionId) => `${podNameFor(sessionId)}-token`;

export function buildSessionPod({ sessionId, agent, agentConfig, sandbox, model, repo }) {
  const set = (v) => (Array.isArray(v) ? v.length : v && typeof v === "object" ? Object.keys(v).length : !!v);
  const proxy = `http://${sandbox.proxyHost}:${agentConfig.egressPort}`;
  const noProxy = "localhost,127.0.0.1";
  const env = [
    ["HOME", "/home/agent"],
    ["HTTPS_PROXY", proxy], ["HTTP_PROXY", proxy], ["https_proxy", proxy], ["http_proxy", proxy],
    ["NO_PROXY", noProxy], ["no_proxy", noProxy],
    ["CANOPY_RUNNER_TOKEN_FILE", `${TOKEN_DIR}/token`],
    ["CANOPY_RUNNER_PORT", String(sandbox.runnerPort)],
    ["CANOPY_AGENT", agent],
    ["CANOPY_AGENT_COMMAND", JSON.stringify(agentConfig.command)],
    ["CANOPY_MODEL", model || ""],
    ["CANOPY_PERMISSION_MODE", agentConfig.permissionMode || "bypassPermissions"],
    ["CANOPY_REPO_URL", repo || ""],
  ].map(([name, value]) => ({ name, value }));

  return {
    apiVersion: "v1",
    kind: "Pod",
    metadata: {
      name: podNameFor(sessionId),
      labels: {
        "app.kubernetes.io/name": "canopy-sandbox",
        "canopy.dev/agent": agent,
        "canopy.dev/session": String(sessionId).toLowerCase().replace(/[^a-z0-9-_.]/g, "-").slice(0, 63),
        ...(sandbox.podLabels || {}),
      },
    },
    spec: {
      restartPolicy: "Never",
      serviceAccountName: sandbox.serviceAccount,
      automountServiceAccountToken: false,
      enableServiceLinks: false,
      activeDeadlineSeconds: sandbox.maxSessionMinutes * 60,
      securityContext: {
        runAsNonRoot: true,
        runAsUser: sandbox.runAsUser,
        runAsGroup: sandbox.runAsGroup ?? sandbox.runAsUser,
        fsGroup: sandbox.fsGroup ?? sandbox.runAsUser,
        seccompProfile: { type: "RuntimeDefault" },
      },
      ...(set(sandbox.runtimeClassName) ? { runtimeClassName: sandbox.runtimeClassName } : {}),
      ...(set(sandbox.nodeSelector) ? { nodeSelector: sandbox.nodeSelector } : {}),
      ...(set(sandbox.tolerations) ? { tolerations: sandbox.tolerations } : {}),
      ...(set(sandbox.imagePullSecrets) ? { imagePullSecrets: sandbox.imagePullSecrets } : {}),
      containers: [{
        name: "agent",
        image: agentConfig.image,
        command: ["node", "/app/server/sandbox/runner.mjs"],
        workingDir: "/workspace",
        env,
        ...(agentConfig.credentialsSecret ? { envFrom: [{ secretRef: { name: agentConfig.credentialsSecret, optional: false } }] } : {}),
        ports: [{ containerPort: sandbox.runnerPort }],
        readinessProbe: { httpGet: { path: "/healthz", port: sandbox.runnerPort }, periodSeconds: 2 },
        resources: sandbox.resources,
        securityContext: {
          allowPrivilegeEscalation: false,
          readOnlyRootFilesystem: !!sandbox.readOnlyRootFilesystem,
          capabilities: { drop: ["ALL"] },
        },
        volumeMounts: [
          { name: "workspace", mountPath: "/workspace" },
          { name: "tmp", mountPath: "/tmp" },
          { name: "home", mountPath: "/home/agent" },
          { name: "runner-token", mountPath: TOKEN_DIR, readOnly: true },
        ],
      }],
      volumes: [
        { name: "workspace", emptyDir: { sizeLimit: sandbox.workspaceSizeLimit } },
        { name: "tmp", emptyDir: {} },
        { name: "home", emptyDir: {} },
        // Created by the manager right after the pod, owned by the pod so it is deleted with it.
        { name: "runner-token", secret: { secretName: tokenSecretFor(sessionId), defaultMode: 0o440 } },
      ],
    },
  };
}
