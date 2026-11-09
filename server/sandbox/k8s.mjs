import fs from "node:fs";
import https from "node:https";

const SA = "/var/run/secrets/kubernetes.io/serviceaccount";

export function createK8sClient({ env = process.env, readFile = fs.readFileSync, request = https.request } = {}) {
  let token = null;
  let tokenAt = 0;
  let ca = null;
  const getToken = () => {
    if (!token || Date.now() - tokenAt > 60000) {
      token = String(readFile(`${SA}/token`, "utf8")).trim();
      tokenAt = Date.now();
    }
    return token;
  };

  function call(method, path, body) {
    return new Promise((resolve, reject) => {
      ca ??= readFile(`${SA}/ca.crt`);
      const payload = body === undefined ? null : JSON.stringify(body);
      const req = request({
        host: env.KUBERNETES_SERVICE_HOST,
        port: Number(env.KUBERNETES_SERVICE_PORT || 443),
        method,
        path,
        ca,
        headers: {
          authorization: `Bearer ${getToken()}`,
          accept: "application/json",
          ...(payload ? { "content-type": "application/json", "content-length": Buffer.byteLength(payload) } : {}),
        },
      }, (res) => {
        const chunks = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let json = null;
          try { json = text ? JSON.parse(text) : null; } catch {}
          if (res.statusCode >= 200 && res.statusCode < 300) return resolve({ status: res.statusCode, body: json });
          const err = new Error(json?.message || text || `kubernetes API ${res.statusCode}`);
          err.status = res.statusCode;
          reject(err);
        });
      });
      req.setTimeout(30_000, () => req.destroy(new Error("kubernetes API request timed out")));
      req.on("error", reject);
      if (payload) req.write(payload);
      req.end();
    });
  }

  const base = (ns) => `/api/v1/namespaces/${encodeURIComponent(ns)}/pods`;
  return {
    createPod: async (ns, manifest) => (await call("POST", base(ns), manifest)).body,
    createSecret: async (ns, manifest) => (await call("POST", `/api/v1/namespaces/${encodeURIComponent(ns)}/secrets`, manifest)).body,
    async getPod(ns, name) {
      try { return (await call("GET", `${base(ns)}/${encodeURIComponent(name)}`)).body; }
      catch (err) { if (err.status === 404) return null; throw err; }
    },
    async deletePod(ns, name) {
      try { await call("DELETE", `${base(ns)}/${encodeURIComponent(name)}`); }
      catch (err) { if (err.status !== 404) throw err; }
    },
    async listPods(ns, labelSelector) {
      const q = labelSelector ? `?labelSelector=${encodeURIComponent(labelSelector)}` : "";
      return (await call("GET", base(ns) + q)).body;
    },
  };
}
