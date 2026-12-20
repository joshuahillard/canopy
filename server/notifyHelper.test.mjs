import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createServer } from "./server.mjs";
import { createNotify } from "./notify.mjs";

const SH = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "tools", "canopy-notify.sh");
const ROOT = "/tmp/agent-scratch/canopy-f6-tests";
const scratch = () => { fs.mkdirSync(ROOT, { recursive: true }); return fs.mkdtempSync(path.join(ROOT, "h-")); };

function run(port, queue, args) {
  const env = { ...process.env, CANOPY_PORT: String(port), CANOPY_NOTIFY_QUEUE: queue };
  delete env.CANOPY_DATA;
  delete env.CANOPY_DATA_ROOT;
  return new Promise((ok) => execFile("sh", [SH, ...args], { env }, (err, stdout, stderr) => ok({ code: err ? err.code : 0, stdout, stderr })));
}

test("helper appends to the queue when the server is down", async () => {
  const dir = scratch();
  const closed = await new Promise((ok) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
  const queue = path.join(dir, "n", "queue.jsonl");
  const r = await run(closed, queue, ["--source", "cron", "--id", "7", "--title", 'He said "hi"', "--urgency", "now", "--link", "https://x.test/a"]);
  assert.equal(r.code, 0);
  assert.equal(r.stdout, "");
  const lines = fs.readFileSync(queue, "utf8").trim().split("\n");
  assert.equal(lines.length, 1);
  assert.deepEqual(JSON.parse(lines[0]), { source: "cron", sourceId: "7", urgency: "now", title: 'He said "hi"', link: "https://x.test/a" });
});

test("helper posts to a live server", async () => {
  const dir = scratch();
  const notify = createNotify({ queueFile: path.join(dir, "notify", "queue.jsonl"), stateFile: path.join(dir, "notify", "state.json") });
  const server = createServer({ dataDir: path.join(dir, "events"), sessionsDir: path.join(dir, "sessions"), notify });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const queue = path.join(dir, "fallback.jsonl");
  try {
    const r = await run(server.address().port, queue, ["--source", "ci", "--id", "1", "--title", "Build failed"]);
    assert.equal(r.code, 0);
    assert.equal(fs.existsSync(queue), false);
    assert.equal(notify.list().items[0].title, "Build failed");
  } finally {
    server.closeClients?.();
    const c = new Promise((ok) => server.close(ok));
    server.closeAllConnections();
    await c;
  }
});
