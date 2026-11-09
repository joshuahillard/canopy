import crypto from "node:crypto";
import { buildSessionPod, podNameFor, tokenSecretFor } from "./podSpec.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const isReady = (pod) => pod?.status?.phase === "Running" && (pod.status.conditions || []).some((c) => c.type === "Ready" && c.status === "True");
const live = (pod) => pod && !["Failed", "Succeeded"].includes(pod.status?.phase);

export function createSandboxManager({ config, namespace, k8s, fetch = globalThis.fetch, onEvent, log = console, readyTimeoutMs = 120000, pollMs = 1000, backoffMs = 500 }) {
  const ns = config.sandbox.namespace || namespace;
  const port = config.sandbox.runnerPort;
  const followers = new Map();
  // Every replica derives the same per-session token, so it lives nowhere but the session's own Secret.
  const tokenFor = (sessionId) => crypto.createHmac("sha256", config.sessionSecret).update(`runner:${sessionId}`).digest("hex");

  async function target(sessionId) {
    const pod = await k8s.getPod(ns, podNameFor(sessionId));
    if (!live(pod)) return null;
    return { pod, base: `http://${pod.status?.podIP}:${port}`, headers: { authorization: `Bearer ${tokenFor(sessionId)}` } };
  }

  async function prompt(sessionId, text) {
    const t = await target(sessionId);
    if (!t) throw new Error("sandbox pod not found");
    const res = await fetch(`${t.base}/prompt`, { method: "POST", headers: { ...t.headers, "content-type": "application/json" }, body: JSON.stringify({ text }) });
    if (res.status !== 202) throw new Error(`runner rejected prompt: ${res.status}`);
  }

  async function stream(sessionId, f) {
    const t = await target(sessionId);
    if (!t) return false;
    const res = await fetch(`${t.base}/events?after=${f.after}`, { headers: t.headers, signal: f.abort.signal });
    if (res.status !== 200 || !res.body) throw new Error(`events ${res.status}`);
    const dec = new TextDecoder();
    let buf = "";
    for await (const chunk of res.body) {
      buf += dec.decode(chunk, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        let ev;
        try { ev = JSON.parse(line); } catch { continue; }
        await onEvent(sessionId, ev);
        if (typeof ev.seq === "number") f.after = Math.max(f.after, ev.seq);
      }
    }
    return true;
  }

  async function run(sessionId, f) {
    let delay = backoffMs;
    while (!f.abort.signal.aborted) {
      try {
        if (!(await stream(sessionId, f))) break;
        delay = backoffMs;
      } catch (err) {
        if (f.abort.signal.aborted) return;
        log.warn?.(`sandbox follow ${sessionId}: ${err.message}`);
      }
      if (f.abort.signal.aborted) return;
      await sleep(delay);
      delay = Math.min(delay * 2, 10000);
      try { if (!live(await k8s.getPod(ns, podNameFor(sessionId)))) break; } catch {}
    }
    if (f.abort.signal.aborted) return;
    await k8s.deletePod(ns, podNameFor(sessionId)).catch(() => {});
    // The ended write ends the row and frees the follow lock, so retry it until it lands or stop runs.
    for (let d = backoffMs; !f.abort.signal.aborted; d = Math.min(d * 2, 10000)) {
      try { await onEvent(sessionId, { seq: f.after + 1, ts: new Date().toISOString(), kind: "status", status: "ended" }); break; }
      catch (err) { log.warn?.(`sandbox follow ${sessionId}: ${err.message}`); await sleep(d); }
    }
    if (followers.get(sessionId) === f) followers.delete(sessionId);
  }

  function follow(sessionId, afterSeq = 0) {
    if (followers.has(sessionId)) return;
    const f = { after: afterSeq, abort: new AbortController() };
    followers.set(sessionId, f);
    run(sessionId, f);
  }

  async function stop(sessionId) {
    followers.get(sessionId)?.abort.abort();
    followers.delete(sessionId);
    await k8s.deletePod(ns, podNameFor(sessionId));
  }

  async function start({ sessionId, agent, model, prompt: first, repo }) {
    const agentConfig = config.agents[agent];
    const manifest = buildSessionPod({ sessionId, agent, agentConfig, sandbox: config.sandbox, model, repo });
    const podName = manifest.metadata.name;
    const created = await k8s.createPod(ns, manifest);
    try {
      const runnerToken = tokenFor(sessionId);
      await k8s.createSecret(ns, {
        apiVersion: "v1", kind: "Secret", type: "Opaque",
        metadata: {
          name: tokenSecretFor(sessionId), labels: manifest.metadata.labels,
          ownerReferences: [{ apiVersion: "v1", kind: "Pod", name: podName, uid: created.metadata.uid }],
        },
        stringData: { token: runnerToken },
      });
      const deadline = Date.now() + readyTimeoutMs;
      for (;;) {
        const pod = await k8s.getPod(ns, podName);
        if (pod?.status?.phase === "Failed") throw new Error(`sandbox pod failed: ${pod.status.reason || pod.status.message || "unknown"}`);
        if (isReady(pod) && pod.status.podIP) break;
        if (Date.now() >= deadline) throw new Error("sandbox pod not ready before timeout");
        await sleep(pollMs);
      }
      if (first) await prompt(sessionId, first);
    } catch (err) {
      await k8s.deletePod(ns, podName).catch(() => {});
      throw err;
    }
    return { podName };
  }

  return { start, follow, prompt, stop, following: (id) => followers.has(id) };
}
