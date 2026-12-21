import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { decodeCloudThreads, listCodexCloud, protobufFields } from "./codexCloud.mjs";
const integer = (n) => { const bytes = []; do { bytes.push((n & 127) | (n > 127 ? 128 : 0)); n = Math.floor(n / 128); } while (n); return Buffer.from(bytes); };
const field = (tag, value) => typeof value === "number" ? Buffer.concat([integer(tag * 8), integer(value)]) : Buffer.concat([integer(tag * 8 + 2), integer(value.length), value]);
const text = (tag, value) => field(tag, Buffer.from(value));
const payload = Buffer.concat([field(1, field(1, Buffer.concat([text(14, "cloud-1"), text(17, "canary"), field(5, 1234), field(29, field(4, Buffer.alloc(0)))])))]);
test("native cloud metadata decodes with numeric seconds and active state", () => {
  assert.deepEqual(decodeCloudThreads(payload), [{ id: "cloud-1", title: "canary", created_at: 1234000, status: "running" }]);
  assert.throws(() => protobufFields(Buffer.from([10, 127])), /Invalid/);
  assert.throws(() => decodeCloudThreads(Buffer.alloc(0)), /Invalid/);
});
test("native transport enforces gRPC outcome and keeps credentials out of errors", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-native-test-"));
  fs.writeFileSync(`${home}/auth.json`, JSON.stringify({ tokens: { access_token: "test-token", account_id: "fixture-account" } }));
  try {
    let refreshes = 0;
    for (const grpc of ["0", "16", "refresh"]) {
      const client = new EventEmitter(); client.destroy = () => {}; client.close = () => {};
      client.request = (headers) => {
        assert.equal(headers.authorization, "Bearer test-token");
        const request = new EventEmitter(); request.setTimeout = () => {};
        request.end = () => queueMicrotask(() => {
          request.emit("response", { ":status": 200 });
          const header = Buffer.alloc(5); header.writeUInt32BE(payload.length, 1);
          request.emit("data", Buffer.concat([header, payload]));
          request.emit("trailers", { "grpc-status": grpc === "refresh" ? (refreshes ? "0" : "16") : grpc }); request.emit("end");
        }); return request;
      };
      if (grpc === "refresh") {
        assert.equal((await listCodexCloud({ home, connect: () => client, refreshAuth: async () => { refreshes++; } }))[0].id, "cloud-1");
        assert.equal(refreshes, 1);
      } else if (grpc === "0") assert.equal((await listCodexCloud({ home, connect: () => client }))[0].id, "cloud-1");
      else await assert.rejects(listCodexCloud({ home, connect: () => client, retry: false }), (error) => /gRPC 16/.test(error.message) && !error.message.includes("test-token"));
    }
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
test("a failed second listing after a good refresh keeps its own error", async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "cloud-native-test-"));
  fs.writeFileSync(`${home}/auth.json`, JSON.stringify({ tokens: { access_token: "test-token", account_id: "fixture-account" } }));
  try {
    let calls = 0;
    const client = new EventEmitter(); client.destroy = () => {}; client.close = () => {};
    client.request = () => {
      const request = new EventEmitter(); request.setTimeout = () => {};
      request.end = () => queueMicrotask(() => { request.emit("response", { ":status": calls++ ? 503 : 401 }); request.emit("end"); });
      return request;
    };
    await assert.rejects(listCodexCloud({ home, connect: () => client, refreshAuth: async () => {} }), /listing rejected \(HTTP 503/);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});
