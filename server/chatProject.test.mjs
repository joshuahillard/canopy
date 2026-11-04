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
