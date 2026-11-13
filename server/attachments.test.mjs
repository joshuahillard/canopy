import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import pathWin from "node:path";
import {
  sanitizeName, createAttachmentStore, LIMITS, isImageMime, readStreamUpload,
} from "./attachments.mjs";
import { userMessage } from "./claudeAdapter.mjs";
import { buildCodexArgs } from "./codexAdapter.mjs";
import { buildClaudeUserMessage, cursorStdinPrompt } from "./attachmentDelivery.mjs";
import { createSessionManager } from "./sessions.mjs";
import http from "node:http";

const rm = (p) => { try { fs.rmSync(p, { recursive: true, force: true }); } catch {} };

test("sanitizeName strips path segments and reserved names", () => {
  assert.equal(sanitizeName("report.zip"), "report.zip");
  assert.equal(sanitizeName("..\\x"), "x");
  assert.equal(sanitizeName("../x"), "x");
  assert.equal(sanitizeName("C:\\evil\\note.txt"), "note.txt");
  assert.equal(sanitizeName("CON"), "_CON");
  assert.equal(sanitizeName("com1.log"), "_com1.log");
  assert.throws(() => sanitizeName(""), (e) => e.status === 400);
  assert.throws(() => sanitizeName("..."), (e) => e.status === 400);
  assert.equal(sanitizeName("a".repeat(200)).length, 120);
});

test("client path in the display name is ignored", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "att-safe-"));
  const chat = "11111111-1111-4111-8111-111111111111";
  try {
    const store = createAttachmentStore({ root, sessions: { has: () => true } });
    const info = store.upload({ name: "..\\inner\\ok.txt", mime: "text/plain", chatId: chat, body: Buffer.from("hi") });
    assert.equal(info.name, "ok.txt");
    assert.ok(fs.existsSync(path.join(root, chat, info.id, "ok.txt")));
    const hit = store.serve(chat, info.id);
    assert.ok(path.resolve(hit.file).startsWith(path.resolve(root)));
  } finally { rm(root); }
});

test("upload cap and unknown chat", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "att-cap-"));
  try {
    const store = createAttachmentStore({ root, sessions: { has: () => false } });
    assert.throws(() => store.upload({ name: "big.bin", mime: "application/octet-stream", chatId: null, body: Buffer.alloc(LIMITS.MAX_FILE + 1) }), (e) => e.status === 413);
    assert.throws(() => store.upload({ name: "x.txt", mime: "text/plain", chatId: "11111111-1111-4111-8111-111111111111", body: Buffer.from("x") }), (e) => e.status === 404);
    const staged = store.upload({ name: "s.txt", mime: "text/plain", chatId: null, body: Buffer.from("staged") });
    assert.equal(staged.kind, "file");
  } finally { rm(root); }
});

test("resolveIds enforces UUID and message totals", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "att-res-"));
  const chat = "22222222-2222-4222-8222-222222222222";
  try {
    const store = createAttachmentStore({ root, sessions: { has: (id) => id === chat } });
    const a = store.upload({ name: "a.txt", mime: "text/plain", chatId: chat, body: Buffer.from("a") });
    assert.throws(() => store.resolveIds(chat, ["not-a-uuid"]), (e) => e.status === 400);
    const r = store.resolveIds(chat, [a.id]);
    assert.equal(r[0].abs, path.join(root, chat, a.id, "a.txt"));
    store.markUsed(chat, [a.id]);
    assert.throws(() => store.resolveIds(chat, [a.id]), (e) => e.status === 400);
  } finally { rm(root); }
});

test("GET serve uses image allowlist", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "att-get-"));
  const chat = "33333333-3333-4333-8333-333333333333";
  try {
    const store = createAttachmentStore({ root, sessions: { has: () => true } });
    const png = store.upload({ name: "p.png", mime: "image/png", chatId: chat, body: Buffer.from("PNG") });
    const hit = store.serve(chat, png.id);
    assert.equal(hit.mime, "image/png");
    assert.equal(hit.inline, true);
    const bin = store.upload({ name: "x.bin", mime: "application/x-custom", chatId: chat, body: Buffer.from("B") });
    const hit2 = store.serve(chat, bin.id);
    assert.equal(hit2.mime, "application/octet-stream");
    assert.equal(hit2.inline, false);
    assert.ok(isImageMime("image/webp"));
    assert.ok(!isImageMime("image/svg+xml"));
  } finally { rm(root); }
});

test("staging sweep and chat delete remove folders", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "att-cl-"));
  const chat = "44444444-4444-4444-8444-444444444444";
  try {
    const store = createAttachmentStore({ root, sessions: { has: () => true } });
    store.upload({ name: "old.txt", mime: "text/plain", chatId: null, body: Buffer.from("old") });
    const staging = path.join(root, "_staging");
    const id = fs.readdirSync(staging)[0];
    const metaPath = path.join(staging, id, ".meta.json");
    const meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
    meta.created = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    fs.writeFileSync(metaPath, JSON.stringify(meta));
    createAttachmentStore({ root, sessions: { has: () => true } });
    assert.equal(fs.existsSync(path.join(staging, id)), false);
    store.upload({ name: "c.txt", mime: "text/plain", chatId: chat, body: Buffer.from("c") });
    store.deleteChatFolder(chat);
    assert.equal(fs.existsSync(path.join(root, chat)), false);
  } finally { rm(root); }
});

test("userMessage puts text before image blocks", () => {
  const img = { type: "image", source: { type: "base64", media_type: "image/png", data: "abc" } };
  const m = userMessage("hi", [img]);
  assert.equal(m.message.content[0].type, "text");
  assert.equal(m.message.content[1].type, "image");
});

test("buildClaudeUserMessage embeds small images", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "att-cl-"));
  try {
    const resolved = [{ id: "1", name: "p.png", mime: "image/png", size: 4, kind: "image", abs: path.join(root, "p.png") }];
    fs.writeFileSync(resolved[0].abs, Buffer.from("png"));
    const m = buildClaudeUserMessage("look", resolved);
    assert.equal(m.message.content.length, 2);
    assert.equal(m.message.content[1].type, "image");
  } finally { rm(root); }
});

test("buildCodexArgs adds -i per image", () => {
  const args = buildCodexArgs({ model: "gpt-6-luna", cwd: "/w", images: ["/a.png", "/b.jpg"] });
  assert.deepEqual(args.filter((x) => x === "-i"), ["-i", "-i"]);
  assert.ok(args.includes("/a.png"));
});

test("cursor stdin prompt lists attached paths", () => {
  const p = cursorStdinPrompt("", [{ abs: "/tmp/f.txt", name: "f.txt", kind: "file", mime: "text/plain", size: 1 }]);
  assert.match(p, /Attached files:/);
  assert.match(p, /\/tmp\/f\.txt/);
});

test("readStreamUpload rejects bodies over cap", async () => {
  await new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      readStreamUpload(req, res, 8, () => { json(res, 200, { ok: true }); });
    });
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      const req = http.request({ host: "127.0.0.1", port, method: "POST", path: "/" }, (res) => {
        assert.equal(res.statusCode, 413);
        server.close(() => resolve());
      });
      req.on("error", reject);
      req.end(Buffer.alloc(20));
    });
  });
});

test("queue migrates string entries", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "att-q-"));
  const sessDir = path.join(root, "sessions");
  const id = "55555555-5555-4555-8555-555555555555";
  try {
    fs.mkdirSync(sessDir, { recursive: true });
    fs.writeFileSync(path.join(sessDir, `${id}.json`), JSON.stringify({
      id, cwd: root, model: "claude-haiku-5-5", mode: "default", title: "t", status: "stopped", created: "x", last: "x",
      queue: ["hello", { text: "with", attachments: ["a"] }],
    }));
    const m = createSessionManager({ dir: sessDir });
    const s = m.get(id, 0).session;
    assert.equal(s.queued, 0);
  } finally { rm(root); }
});

test("send accepts attachments without text", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "att-send-"));
  const sessDir = path.join(root, "sessions");
  const attRoot = path.join(root, "attachments");
  const chat = "66666666-6666-4666-8666-666666666666";
  try {
    fs.mkdirSync(sessDir, { recursive: true });
    fs.writeFileSync(path.join(sessDir, `${chat}.json`), JSON.stringify({
      id: chat, cwd: root, model: "claude-haiku-5-5", mode: "default", title: "t", status: "stopped", created: "x", last: "x", claudeSessionId: "x",
    }));
    const attachments = createAttachmentStore({ root: attRoot, sessions: { has: () => true } });
    const m = createSessionManager({ dir: sessDir, attachments });
    const up = attachments.upload({ name: "f.txt", mime: "text/plain", chatId: chat, body: Buffer.from("data") });
    assert.throws(() => m.send(chat, "   ", {}), (e) => e.status === 400);
    assert.throws(() => m.send(chat, "", {}), (e) => e.status === 400);
    assert.doesNotThrow(() => m.send(chat, "", { attachments: [up.id] }));
  } finally { rm(root); }
});

function json(res, code, obj) {
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify(obj));
}
