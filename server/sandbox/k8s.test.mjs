import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createK8sClient } from "./k8s.mjs";

test("a hung API server rejects getPod after the request timeout", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const req = Object.assign(new EventEmitter(), {
    write() {}, end() {},
    setTimeout(ms, cb) { setTimeout(cb, ms); },
    destroy(err) { this.emit("error", err); },
  });
  const client = createK8sClient({
    env: { KUBERNETES_SERVICE_HOST: "k8s" },
    readFile: () => "x",
    request: () => req,
  });
  const p = client.getPod("ns", "pod");
  await Promise.resolve();
  t.mock.timers.tick(30_000);
  await assert.rejects(p, /timed out/);
});
