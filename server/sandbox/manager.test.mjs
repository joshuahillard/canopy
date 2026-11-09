import test from "node:test";
import assert from "node:assert/strict";
import { createSandboxManager } from "./manager.mjs";
import { createHmac } from "node:crypto";
import { podNameFor, tokenSecretFor } from "./podSpec.mjs";

const config = {
  sessionSecret: "s".repeat(32),
  agents: { claude: { image: "i", command: ["claude"], credentialsSecret: "s", egressPort: 3128 } },
  sandbox: { namespace: "sb", serviceAccount: "x", runAsUser: 1, runAsGroup: 1, fsGroup: 1, resources: {}, workspaceSizeLimit: "1Gi", maxSessionMinutes: 1, proxyHost: "p", runnerPort: 7070 },
};
const quiet = { warn() {}, log() {} };
const until = async (fn) => { for (let i = 0; i < 200 && !fn(); i++) await new Promise((r) => setTimeout(r, 10)); assert.ok(fn(), "condition"); };

function fakeK8s({ readyAfter = 2, phase } = {}) {
  const pods = new Map();
  let gets = 0;
  const calls = { created: [], deleted: [], secrets: [] };
  return {
    pods, calls,
    async createPod(ns, m) { calls.created.push(ns); pods.set(m.metadata.name, m); return { ...m, metadata: { ...m.metadata, uid: "uid-1" } }; },
    async createSecret(ns, m) { calls.secrets.push([ns, m]); return m; },
    async getPod(ns, name) {
      const m = pods.get(name);
      if (!m) return null;
      gets++;
      if (phase) return { ...m, status: { phase } };
      const ready = gets >= readyAfter;
      return { ...m, status: { phase: ready ? "Running" : "Pending", podIP: "10.0.0.5", conditions: ready ? [{ type: "Ready", status: "True" }] : [] } };
    },
    async deletePod(ns, name) { calls.deleted.push(name); pods.delete(name); },
  };
}

const ndjson = (events) => new Response(new ReadableStream({ start(c) { for (const e of events) c.enqueue(new TextEncoder().encode(JSON.stringify(e) + "\n")); c.close(); } }), { status: 200 });

test("start waits for ready and posts the prompt; follow ends when the pod is gone", async () => {
  const k8s = fakeK8s();
  const requests = [];
  const got = [];
  const fetch = async (url, init = {}) => {
    requests.push({ url, init });
    if (url.endsWith("/prompt")) return new Response(null, { status: 202 });
    k8s.pods.clear();
    return ndjson([{ seq: 1, kind: "text", text: "hi" }]);
  };
  const m = createSandboxManager({ config, namespace: "ns", k8s, fetch, onEvent: (id, ev) => got.push([id, ev]), log: quiet, pollMs: 5, backoffMs: 5 });
  const { podName } = await m.start({ sessionId: "S1", agent: "claude", model: "m", prompt: "hello" });
  assert.equal(podName, podNameFor("S1"));
  assert.deepEqual(k8s.calls.created, ["sb"]);
  assert.equal(requests[0].url, "http://10.0.0.5:7070/prompt");
  assert.equal(JSON.parse(requests[0].init.body).text, "hello");
  const token = createHmac("sha256", config.sessionSecret).update("runner:S1").digest("hex");
  assert.equal(requests[0].init.headers.authorization, `Bearer ${token}`);
  const [secretNs, secret] = k8s.calls.secrets[0];
  assert.equal(secretNs, "sb");
  assert.equal(secret.metadata.name, tokenSecretFor("S1"));
  assert.deepEqual(secret.metadata.ownerReferences, [{ apiVersion: "v1", kind: "Pod", name: podNameFor("S1"), uid: "uid-1" }]);
  assert.deepEqual(secret.stringData, { token });
  assert.equal(JSON.stringify(k8s.pods.get(podNameFor("S1"))).includes(token), false);
  assert.equal(m.following("S1"), false);
  m.follow("S1", 0);
  await until(() => got.some(([, e]) => e.status === "ended"));
  assert.equal(got.filter(([, e]) => e.status === "ended").length, 1);
  assert.equal(got.find(([, e]) => e.status === "ended")[1].seq, 2);
  assert.deepEqual(got[0], ["S1", { seq: 1, kind: "text", text: "hi" }]);
  assert.equal(m.following("S1"), false);
});

test("follow works on another replica and reconnects after the last seq", async () => {
  const k8s = fakeK8s({ readyAfter: 1 });
  const m0 = createSandboxManager({ config, namespace: "ns", k8s, fetch: async () => new Response(null, { status: 202 }), onEvent() {}, log: quiet, pollMs: 5 });
  await m0.start({ sessionId: "S2", agent: "claude", prompt: "x" }).catch(() => {});
  const urls = [];
  const got = [];
  const m = createSandboxManager({
    config, namespace: "ns", k8s, log: quiet, backoffMs: 5, onEvent: (id, ev) => got.push(ev),
    fetch: async (url) => {
      urls.push(url);
      if (urls.length === 1) return ndjson([{ seq: 1, kind: "text" }, { seq: 2, kind: "text" }]);
      if (urls.length === 2) return new Response(new ReadableStream({ start() {} }), { status: 200 });
    },
  });
  m.follow("S2", 0);
  m.follow("S2", 0);
  await until(() => urls.length >= 2);
  assert.match(urls[0], /after=0$/);
  assert.match(urls[1], /after=2$/);
  assert.equal(m.following("S2"), true);
  await m.stop("S2");
  assert.equal(m.following("S2"), false);
  assert.equal(k8s.calls.deleted.at(-1), podNameFor("S2"));
  assert.ok(!got.some((e) => e.status === "ended"));
});

test("start deletes the pod on timeout and on Failed", async () => {
  const stuck = fakeK8s({ readyAfter: 1e9 });
  const m = createSandboxManager({ config, namespace: "ns", k8s: stuck, onEvent() {}, log: quiet, readyTimeoutMs: 50, pollMs: 5 });
  await assert.rejects(m.start({ sessionId: "S3", agent: "claude", prompt: "x" }), /not ready/);
  assert.deepEqual(stuck.calls.deleted, [podNameFor("S3")]);

  const failed = fakeK8s({ phase: "Failed" });
  const m2 = createSandboxManager({ config, namespace: "ns", k8s: failed, onEvent() {}, log: quiet, pollMs: 5 });
  await assert.rejects(m2.start({ sessionId: "S4", agent: "claude", prompt: "x" }), /failed/);
  assert.deepEqual(failed.calls.deleted, [podNameFor("S4")]);
});

test("prompt looks the pod up by name", async () => {
  const k8s = fakeK8s({ readyAfter: 1 });
  await k8s.createPod("sb", { metadata: { name: podNameFor("S5") }, spec: { containers: [{ env: [] }] } });
  let seen;
  const m = createSandboxManager({ config, namespace: "ns", k8s, onEvent() {}, log: quiet, fetch: async (url, init) => { seen = { url, init }; return new Response(null, { status: 202 }); } });
  await m.prompt("S5", "more");
  assert.equal(seen.url, "http://10.0.0.5:7070/prompt");
  assert.equal(seen.init.headers.authorization, `Bearer ${createHmac("sha256", config.sessionSecret).update("runner:S5").digest("hex")}`);
  await assert.rejects(m.prompt("missing", "x"), /not found/);
});

test("a failed event write is retried from the last persisted seq and warns", async () => {
  const k8s = fakeK8s({ readyAfter: 1 });
  await k8s.createPod("sb", { metadata: { name: podNameFor("S3") } });
  const urls = [], got = [], warned = [];
  let failed = false;
  const m = createSandboxManager({
    config, namespace: "ns", k8s, backoffMs: 5, log: { warn: (w) => warned.push(w) },
    onEvent: async (id, ev) => { if (ev.seq === 2 && !failed) { failed = true; throw new Error("db down"); } got.push(ev.seq); },
    fetch: async (url) => {
      urls.push(url);
      if (urls.length === 1) return ndjson([{ seq: 1, kind: "text" }, { seq: 2, kind: "text" }]);
      if (urls.length === 2) return ndjson([{ seq: 2, kind: "text" }]);
      return new Response(new ReadableStream({ start() {} }), { status: 200 });
    },
  });
  m.follow("S3", 0);
  await until(() => got.includes(2));
  assert.deepEqual(got, [1, 2]);
  assert.match(urls[1], /after=1$/);
  assert.match(warned[0], /db down/);
  await m.stop("S3");
});

test("a failed ended write is retried until it lands", async () => {
  const k8s = fakeK8s();
  let fails = 2;
  const got = [];
  const m = createSandboxManager({ config, namespace: "ns", k8s, onEvent: (id, ev) => { if (ev.status === "ended" && fails-- > 0) throw new Error("db down"); got.push(ev); }, log: quiet, pollMs: 5, backoffMs: 5 });
  m.follow("S9", 4);
  await until(() => got.some((e) => e.status === "ended"));
  assert.equal(got.find((e) => e.status === "ended").seq, 5);
  assert.equal(m.following("S9"), false);
});
