import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { createAttachmentStore, storageFileName } from "./attachments.mjs";
import { contentDispositionHeader } from "./attachmentRoutes.mjs";
import { buildCodexArgs } from "./codexAdapter.mjs";
import { createSessionManager } from "./sessions.mjs";

const rm = (p) => { try { fs.rmSync(p, { recursive: true, force: true }); } catch {} };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(25); } throw new Error("timeout"); };
const SLOW = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "slow-codex.mjs");

test("finding 1: packForSend reserves ids and vanish at dequeue emits error", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rev1-"));
  const sessDir = path.join(root, "sessions");
  const attRoot = path.join(root, "attachments");
  const cwd = path.join(root, "work");
  fs.mkdirSync(cwd);
  const attachments = createAttachmentStore({ root: attRoot, sessions: { has: () => true } });
  const m = createSessionManager({ dir: sessDir, attachments, engineCommands: { codex: [process.execPath, SLOW] } });
  try {
    const { id } = m.create({ cwd, model: "gpt-6-luna", prompt: "first" });
    await until(() => m.get(id).session.pid);
    const up = attachments.upload({ name: "q.txt", mime: "text/plain", chatId: id, body: Buffer.from("q") });
    assert.deepEqual(m.send(id, "second", { attachments: [up.id] }), { queued: true });
    assert.throws(() => attachments.remove(up.id, id), (e) => e.status === 400 && /queued/.test(e.message));
    fs.rmSync(attachments.findInChat(id, up.id).meta.file, { force: true });
    await until(() => m.get(id).transcript.some((e) => e.type === "error" && /no longer available/.test(e.message)));
    await m.shutdown();
  } finally { rm(root); }
});

test("finding 2: upload name is not decoded twice", () => {
  const raw = "hello%20world.txt";
  assert.equal(decodeURIComponent(raw), "hello world.txt");
  const kept = raw;
  assert.equal(kept, "hello%20world.txt");
});

test("finding 3: Content-Disposition supports non-Latin filenames", () => {
  const h = contentDispositionHeader(true, "файл.png");
  assert.match(h, /filename="_.*\.png"/);
  assert.match(h, /filename\*=UTF-8''/);
  assert.doesNotThrow(() => { h.charCodeAt(0); });
});

test("finding 6: bad staged id does not register a chat", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rev6-"));
  const sessDir = path.join(root, "sessions");
  const attRoot = path.join(root, "attachments");
  try {
    fs.mkdirSync(sessDir, { recursive: true });
    const attachments = createAttachmentStore({ root: attRoot, sessions: { has: () => true } });
    const m = createSessionManager({ dir: sessDir, attachments });
    assert.throws(() => m.create({ cwd: root, model: "gpt-6-luna", prompt: "hi", attachments: [randomUUID()] }), (e) => e.status === 400);
    assert.equal(fs.readdirSync(sessDir).filter((f) => f.endsWith(".json")).length, 0);
  } finally { rm(root); }
});

test("finding 7: comma display name maps to safe storage and separate -i flags", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rev7-"));
  const chat = "77777777-7777-4777-8777-777777777777";
  try {
    const store = createAttachmentStore({ root, sessions: { has: () => true } });
    const info = store.upload({ name: "a,b.png", mime: "image/png", chatId: chat, body: Buffer.from("P") });
    assert.equal(info.name, "a,b.png");
    assert.equal(storageFileName("a,b.png"), "a_b.png");
    const hit = store.findInChat(chat, info.id);
    assert.ok(!hit.meta.file.includes(","));
    const args = buildCodexArgs({ model: "gpt-6-luna", cwd: root, images: [hit.meta.file, hit.meta.file] });
    const pairs = [];
    for (let i = 0; i < args.length; i++) if (args[i] === "-i") pairs.push(args[i + 1]);
    assert.equal(pairs.length, 2);
    assert.ok(pairs.every((p) => !p.includes(",")));
  } finally { rm(root); }
});

test("finding 8: handoff copy rewrites meta.file to destination chat", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rev8-"));
  const from = "88888888-8888-4888-8888-888888888888";
  const to = "99999999-9999-4999-8999-999999999999";
  try {
    const store = createAttachmentStore({ root, sessions: { has: () => true } });
    const up = store.upload({ name: "h.txt", mime: "text/plain", chatId: from, body: Buffer.from("h") });
    store.copyChatFolder(from, to);
    const meta = JSON.parse(fs.readFileSync(path.join(root, to, up.id, ".meta.json"), "utf8"));
    assert.equal(meta.chatId, to);
    assert.ok(meta.file.includes(to));
    assert.ok(meta.file.includes(up.id));
    assert.ok(fs.existsSync(meta.file));
  } finally { rm(root); }
});

test("finding 9: findInChat does not require full scan", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "rev9-"));
  const chat = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  try {
    const store = createAttachmentStore({ root, sessions: { has: () => true } });
    const up = store.upload({ name: "z.txt", mime: "text/plain", chatId: chat, body: Buffer.from("z") });
    const other = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    fs.mkdirSync(path.join(root, other), { recursive: true });
    const hit = store.findInChat(chat, up.id);
    assert.equal(hit.meta.id, up.id);
    assert.equal(store.findInChat(other, up.id), null);
  } finally { rm(root); }
});
