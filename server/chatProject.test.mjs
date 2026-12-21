import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createServer } from "./server.mjs";

const listen = (s) => new Promise((r) => s.listen(0, "127.0.0.1", () => r(s.address().port)));
const close = (s) => { s.closeClients(); s.closeAllConnections(); return new Promise((r) => s.close(r)); };

test("POST /api/chats/project writes, clears, rejects bad bodies and cross-site", async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "cp-"));
  const server = createServer({ dataDir: path.join(d, "data"), sessionsDir: path.join(d, "sessions") });
  const port = await listen(server);
  const base = `http://127.0.0.1:${port}`;
  const post = (body, headers = {}) => fetch(`${base}/api/chats/project`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
  try {
    const file = path.join(d, "project-overrides.json");
    assert.equal((await post({ key: "h:1", name: "Zed", root: null })).status, 200);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { "h:1": { name: "Zed", root: null } });
    assert.equal((await post({ key: "h:1", name: null })).status, 200);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), {});
    assert.equal((await post({ name: "Zed" })).status, 400);
    assert.equal((await post({ key: "h:1", name: 5 })).status, 400);
    assert.equal((await post("not json")).status, 400);
    assert.equal((await post({ key: "h:1", name: "Zed" }, { "sec-fetch-site": "cross-site", origin: "http://evil.example" })).status, 403);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), {});
  } finally { await close(server); fs.rmSync(d, { recursive: true, force: true }); }
});

test("GET /api/sessions carries a chat's override by its live key or its Claude session key", async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "cp-"));
  const sessionsDir = path.join(d, "sessions");
  fs.mkdirSync(sessionsDir, { recursive: true });
  const seed = (id, claudeSessionId) => fs.writeFileSync(path.join(sessionsDir, `${id}.json`), JSON.stringify({ id, host: "H", cwd: "/w/vault", model: "claude", device: "local", claudeSessionId, created: "2026-12-01T00:00:00.000Z", last: "2026-12-01T00:00:00.000Z", status: "stopped", archived: false }));
  seed("s1", "c1");
  seed("s2", "c2");
  seed("s3", null);
  const server = createServer({ dataDir: path.join(d, "data"), sessionsDir });
  const port = await listen(server);
  const base = `http://127.0.0.1:${port}`;
  const post = (body) => fetch(`${base}/api/chats/project`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  try {
    assert.equal((await post({ key: "live:s1", name: "Support", root: "/w/vault/support" })).status, 200);
    assert.equal((await post({ key: "H:c2", name: "Agent Ops", root: "/w/ops" })).status, 200);
    const rows = (await (await fetch(`${base}/api/sessions`)).json()).sessions;
    const by = Object.fromEntries(rows.map((r) => [r.id, r]));
    assert.deepEqual([by.s1.project, by.s1.root], ["Support", "/w/vault/support"]);
    assert.deepEqual([by.s2.project, by.s2.root], ["Agent Ops", "/w/ops"]);
    assert.equal(by.s3.project, undefined);
    assert.equal((await post({ key: "live:s1", name: null })).status, 200);
    const again = (await (await fetch(`${base}/api/sessions`)).json()).sessions.find((r) => r.id === "s1");
    assert.equal(again.project, undefined);
  } finally { await close(server); fs.rmSync(d, { recursive: true, force: true }); }
});
