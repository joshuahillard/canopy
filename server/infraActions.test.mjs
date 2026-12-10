import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createInfraActions, fakeRunner } from "./infraActions.mjs";

fs.mkdirSync("/tmp/agent-scratch", { recursive: true });
const scratch = fs.mkdtempSync(path.join("/tmp/agent-scratch", "infra-actions-"));
process.on("exit", () => fs.rmSync(scratch, { recursive: true, force: true }));

function rig({ lakeDir = "/tmp/agent-scratch/lake", mac = true, env = {} } = {}) {
  const runner = fakeRunner(env);
  const snoozeFile = path.join(scratch, `s-${Math.random().toString(36).slice(2)}`, "infra-snooze.json");
  const act = createInfraActions({
    runner, snoozeFile, mac, uid: 501, now: () => Date.parse("2026-12-09T15:00:00"), lastRunOf: (id) => (id === "job:com.josh.a" ? 42 : undefined),
    getConfig: async () => ({ lakeDir }),
    jobExtra: async (l) => (l === "com.josh.a" ? { plistPath: "/p/com.josh.a.plist" } : null),
  });
  return { act, runner, snoozeFile };
}
const argv = (r) => r.runner.calls.map((c) => [c.cmd, ...c.args]);

test("run, pause and resume build the launchctl argv", async () => {
  const r = rig();
  for (const action of ["run", "pause", "resume"]) assert.equal((await r.act({ id: "job:com.josh.a", action })).body.ok, true);
  assert.deepEqual(argv(r), [
    ["launchctl", "kickstart", "-k", "gui/501/com.josh.a"],
    ["launchctl", "disable", "gui/501/com.josh.a"], ["launchctl", "bootout", "gui/501", "/p/com.josh.a.plist"],
    ["launchctl", "enable", "gui/501/com.josh.a"], ["launchctl", "bootstrap", "gui/501", "/p/com.josh.a.plist"],
  ]);
});

test("bad action, bad id, bad label are 400; missing plist is 404; non-mac is refused", async () => {
  const r = rig();
  assert.equal((await r.act({ id: "job:com.josh.a", action: "nuke" })).code, 400);
  assert.equal((await r.act({ id: 5, action: "run" })).code, 400);
  assert.equal((await r.act({ id: "job:evil; rm", action: "run" })).code, 400);
  assert.equal((await r.act({ id: "lake:x", action: "run" })).code, 400);
  assert.equal((await r.act({ id: "job:com.josh.gone", action: "run" })).code, 404);
  assert.equal((await rig({ mac: false }).act({ id: "job:com.josh.a", action: "run" })).code, 400);
  assert.equal(r.runner.calls.length, 0);
});

test("refresh runs the lake scripts in lakeDir, only for lake ids and only with lakeDir", async () => {
  const r = rig();
  const out = await r.act({ id: "lake:x", action: "refresh" });
  assert.equal(out.body.ok, true);
  assert.deepEqual(argv(r), [["python3", "scripts/refresh_local.py"], ["python3", "scripts/trends.py", "2026-12-09"]]);
  assert.ok(r.runner.calls.every((c) => c.cwd === "/tmp/agent-scratch/lake"));
  assert.equal((await r.act({ id: "job:com.josh.a", action: "refresh" })).code, 400);
  assert.equal((await rig({ lakeDir: null }).act({ id: "lake:x", action: "refresh" })).code, 400);
});

test("snooze round trip writes and clears infra-snooze.json", async () => {
  const r = rig();
  assert.equal((await r.act({ id: "job:com.josh.a", action: "snooze", hours: 0 })).code, 400);
  assert.equal((await r.act({ id: "job:com.josh.a", action: "snooze", hours: 73 })).code, 400);
  const out = await r.act({ id: "job:com.josh.a", action: "snooze", hours: 4 });
  const until = Date.parse("2026-12-09T15:00:00") + 4 * 3_600_000;
  assert.equal(out.body.snoozedUntil, until);
  assert.deepEqual(JSON.parse(fs.readFileSync(r.snoozeFile, "utf8")), { "job:com.josh.a": { until, atRunAt: 42 } });
  assert.equal((await r.act({ id: "job:com.josh.a", action: "unsnooze" })).body.ok, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(r.snoozeFile, "utf8")), {});
  assert.equal(r.runner.calls.length, 0);
});

test("the fake runner fails the named action with an error string and keeps the cache bust", async () => {
  const r = rig({ env: { CANOPY_INFRA_FAKE_FAIL: "pause" } });
  const out = await r.act({ id: "job:com.josh.a", action: "pause" });
  assert.deepEqual(out.body, { ok: false, action: "pause", error: "fake pause failure" });
  assert.equal((await r.act({ id: "job:com.josh.a", action: "run" })).body.ok, true);
});
