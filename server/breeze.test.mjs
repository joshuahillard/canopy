import { after, test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chatHistory, createBreeze, findWhisper, micFromRegistry, parseItems, pickGpu, vulkanDevices, wavSeconds } from "./breeze.mjs";
import { makePlatform } from "./platform.mjs";

const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), "breeze-test-"));
const wav = (seconds) => {
  const data = Buffer.alloc(seconds * 32000);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + data.length, 4); h.write("WAVE", 8); h.write("fmt ", 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(16000, 24); h.writeUInt32LE(32000, 28);
  h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
};
const STDERR = `ggml_vulkan: Found 2 Vulkan devices:
ggml_vulkan: 0 = AMD Radeon(TM) Graphics (AMD proprietary driver) | uma: 1 | fp16: 1 | bf16: 0
ggml_vulkan: 1 = NVIDIA GeForce RTX 4080 SUPER (NVIDIA) | uma: 0 | fp16: 1 | bf16: 1
`;

test("findWhisper prefers the bundled binary, then a local build, then the env override", () => {
  const win = makePlatform({ platform: "win32", env: {} });
  const server = path.join("C:", "app", "server");
  const bundled = path.join(server, "..", "whisper", "whisper-cli.exe");
  const local = path.join(server, "..", "build", "whisper", "whisper-cli.exe");
  assert.equal(findWhisper({ plat: win, env: {}, serverDir: server, exists: (f) => f === bundled || f === local }), bundled);
  assert.equal(findWhisper({ plat: win, env: {}, serverDir: server, exists: (f) => f === local }), local);
  assert.equal(findWhisper({ plat: win, env: { CANOPY_WHISPER_CLI: "X" }, serverDir: server, exists: (f) => f === "X" }), "X");
  assert.equal(findWhisper({ plat: makePlatform({ platform: "darwin", env: {} }), env: {}, serverDir: "/a/server", exists: (f) => f === path.join("/a/server", "..", "whisper", "whisper-cli") }), path.join("/a/server", "..", "whisper", "whisper-cli"));
  assert.equal(findWhisper({ plat: win, env: {}, serverDir: server, exists: () => false }), null);
});

test("pickGpu keeps whisper on the dedicated GPU when integrated graphics are listed too", () => {
  const devices = vulkanDevices(STDERR);
  assert.deepEqual(devices.map((d) => [d.index, d.integrated]), [[0, true], [1, false]]);
  assert.equal(devices[1].name, "NVIDIA GeForce RTX 4080 SUPER");
  assert.equal(pickGpu(devices), "1");
  assert.equal(pickGpu(devices.slice(1)), null, "one GPU: nothing to pick");
  assert.equal(pickGpu([]), null, "no Vulkan output (Metal or CPU)");
});

test("micFromRegistry reads the Windows privacy switches", () => {
  const allow = "    Value    REG_SZ    Allow\r\n";
  const deny = "    Value    REG_SZ    Deny\r\n";
  assert.equal(micFromRegistry([allow, allow, allow]), "allowed");
  assert.equal(micFromRegistry([allow, allow, deny]), "blocked");
  assert.equal(micFromRegistry([deny, "", ""]), "blocked");
  assert.equal(micFromRegistry(["", "", ""]), "allowed", "missing keys mean Windows default, which is on");
});

test("parseItems keeps known kinds, maps others to note, and rejects empty replies", () => {
  const items = parseItems('Sure:\n{"items":[{"kind":"task","text":" Call the dentist "},{"kind":"todo","text":"Buy coffee"},{"kind":"idea","text":""}]}');
  assert.deepEqual(items, [{ kind: "task", text: "Call the dentist" }, { kind: "note", text: "Buy coffee" }]);
  assert.throws(() => parseItems("no json"));
  assert.throws(() => parseItems('{"items":[]}'));
});

test("wavSeconds reads the header and rejects non-WAV bodies", () => {
  assert.equal(wavSeconds(wav(3)), 3);
  assert.throws(() => wavSeconds(Buffer.from("hello")), /not a WAV/);
});

test("record transcribes, saves, sorts in the background, then pins the dedicated GPU", async () => {
  const dir = scratch();
  try {
    fs.writeFileSync(path.join(dir, "m.bin"), "x");
    const envs = [];
    const breeze = createBreeze({
      dir, bin: () => "whisper-cli", mic: async () => "allowed", env: { A: "1" }, model: { name: "m.bin", size: 1 },
      run: async ({ env, wav: f }) => { envs.push(env.GGML_VK_VISIBLE_DEVICES); assert.ok(fs.existsSync(f)); return { text: " Call the dentist. ", stderr: STDERR }; },
      sort: async (prompt) => { assert.match(prompt, /Call the dentist/); return '{"items":[{"kind":"task","text":"Call the dentist"}]}'; },
    });
    const entry = await breeze.record(wav(2));
    assert.equal(entry.transcript, "Call the dentist.");
    assert.equal(entry.seconds, 2);
    await new Promise((r) => setTimeout(r, 20));
    const s = await breeze.status();
    assert.deepEqual(s.entries[0].items, [{ kind: "task", text: "Call the dentist" }]);
    assert.equal(s.model.ready, true);
    await breeze.record(wav(1));
    assert.deepEqual(envs, [undefined, "1", "1"], "first run lands on device 0 (integrated), reruns on the dedicated GPU, then stays there");
    const saved = JSON.parse(fs.readFileSync(path.join(dir, "entries.json"), "utf8"));
    assert.equal(saved.entries.length, 2);
    assert.deepEqual(fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith("canopy-breeze-")), [], "temp audio is removed");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("record refuses without the engine or the model, and a sort failure is kept for retry", async () => {
  const dir = scratch();
  try {
    const none = createBreeze({ dir, bin: () => null, mic: async () => "unknown" });
    await assert.rejects(none.record(wav(1)), (e) => e.status === 503);
    const noModel = createBreeze({ dir, bin: () => "w", mic: async () => "unknown", model: { name: "m.bin" } });
    await assert.rejects(noModel.record(wav(1)), (e) => e.status === 409);

    fs.writeFileSync(path.join(dir, "m.bin"), "x");
    let fail = true;
    const breeze = createBreeze({ dir, bin: () => "w", mic: async () => "unknown", model: { name: "m.bin" }, run: async () => ({ text: "hi", stderr: "" }),
      sort: async () => { if (fail) throw new Error("spawn claude ENOENT"); return '{"items":[{"kind":"note","text":"hi"}]}'; } });
    const entry = await breeze.record(wav(1));
    await new Promise((r) => setTimeout(r, 20));
    assert.equal((await breeze.status()).entries[0].sortError, "Sorting needs the Claude CLI on this machine.");
    fail = false;
    await breeze.sortEntry(entry);
    assert.deepEqual((await breeze.status()).entries[0].items, [{ kind: "note", text: "hi" }]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("download checks size and sha256 and keeps nothing on a mismatch", async () => {
  const dir = scratch();
  try {
    const body = Buffer.from("model bytes");
    const good = { name: "m.bin", url: "u", size: body.length, sha256: crypto.createHash("sha256").update(body).digest("hex") };
    const fetchImpl = async () => ({ ok: true, body: [body.subarray(0, 4), body.subarray(4)] });
    const wait = async (b) => { for (let i = 0; i < 50 && (await b.status()).model.download && !(await b.status()).model.download.error; i++) await new Promise((r) => setTimeout(r, 5)); return b.status(); };

    const bad = createBreeze({ dir, mic: async () => "unknown", bin: () => null, model: { ...good, sha256: "0" }, fetchImpl });
    bad.startDownload();
    assert.match((await wait(bad)).model.download.error, /did not match/);
    assert.deepEqual(fs.readdirSync(dir), []);

    // A real fetch Response hands back a web ReadableStream body.
    const ok = createBreeze({ dir, mic: async () => "unknown", bin: () => null, model: good, fetchImpl: async () => new Response(body) });
    ok.startDownload();
    const s = await wait(ok);
    assert.equal(s.model.ready, true);
    assert.equal(fs.readFileSync(path.join(dir, "m.bin"), "utf8"), "model bytes");
    ok.removeModel();
    assert.equal((await ok.status()).model.ready, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("mic-settings opens the OS page only for the person at this computer", async () => {
  const opened = [];
  const dir = scratch();
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const breeze = createBreeze({ dir, plat: makePlatform({ platform: "win32", env: {} }), mic: async () => "blocked", bin: () => null, openUrl: (_p, t) => opened.push(t) });
  const call = (device) => new Promise((resolve) => breeze.handle({ method: "POST" }, null, new URL("http://x/api/breeze/mic-settings"), { device, json: (_r, code, body) => resolve({ code, body }) }));
  assert.equal((await call("remote-id")).code, 403);
  assert.equal((await call("local")).code, 200);
  assert.deepEqual(opened, ["ms-settings:privacy-microphone"]);
  assert.equal((await breeze.status()).os, "windows");
});

test("chatHistory keeps the last typed messages and replies, oldest first", () => {
  const log = [{ type: "user", text: "a", ts: "1" }, { type: "tool_use" }, { type: "assistant_text", text: " b ", ts: "2" }, { type: "assistant_text", text: "  " }, { type: "user", text: "c", ts: "3" }];
  assert.deepEqual(chatHistory(log), [{ role: "you", text: "a", ts: "1" }, { role: "agent", text: "b", ts: "2" }, { role: "you", text: "c", ts: "3" }]);
  assert.deepEqual(chatHistory(log, 1), [{ role: "you", text: "c", ts: "3" }]);
});

test("an item links to the chat and Board card it started, and chats return their recent messages", async () => {
  const dir = scratch();
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "m.bin"), "x");
  const breeze = createBreeze({ dir, bin: () => "w", mic: async () => "allowed", model: { name: "m.bin" }, run: async () => ({ text: "Call the dentist", stderr: "" }),
    sort: async () => '{"items":[{"kind":"task","text":"Call the dentist"}]}' });
  const entry = await breeze.record(wav(1));
  await new Promise((r) => setTimeout(r, 20));
  const sessions = { has: (id) => id === "s1", info: () => ({ title: "Dentist", status: "idle" }), transcript: () => [{ type: "user", text: "Call the dentist", ts: "t" }, { type: "assistant_text", text: "Done.", ts: "u" }] };
  const call = (method, pathname, body) => new Promise((resolve) => breeze.handle({ method }, null, new URL(`http://x${pathname}`),
    { device: "local", sessions, readBody: (_q, _r, cb) => cb(body), json: (_r, code, out) => resolve({ code, out }) }));
  assert.equal((await call("PATCH", `/api/breeze/entries/${entry.id}/items/0`, { chat: "s1", card: "Boards/Canopy Board.md", kind: "idea" })).code, 200);
  assert.deepEqual((await breeze.status()).entries[0].items[0], { kind: "task", text: "Call the dentist", chat: "s1", card: "Boards/Canopy Board.md" });
  assert.equal((await call("PATCH", `/api/breeze/entries/${entry.id}/items/5`, { chat: "x" })).code, 404);
  const { out } = await call("GET", "/api/breeze/chats?ids=s1,gone");
  assert.deepEqual(out.chats, [
    { id: "s1", title: "Dentist", status: "idle", messages: [{ role: "you", text: "Call the dentist", ts: "t" }, { role: "agent", text: "Done.", ts: "u" }] },
    { id: "gone", missing: true },
  ]);
});

test("a recording over the size cap gets a 413 reply after the body is read", async () => {
  const dir = scratch();
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "m.bin"), "x");
  const breeze = createBreeze({ dir, bin: () => "w", mic: async () => "allowed", model: { name: "m.bin" } });
  const req = Object.assign(new EventEmitter(), { method: "POST" });
  const done = new Promise((resolve) => breeze.handle(req, null, new URL("http://x/api/breeze/entries"), { json: (_r, code, out) => resolve({ code, out }) }));
  await new Promise((r) => setTimeout(r, 10)); // the route reads the body after a tick, as with a real request
  req.emit("data", Buffer.alloc(40 * 1024 * 1024));
  req.emit("data", Buffer.alloc(30 * 1024 * 1024));
  req.emit("end");
  const { code, out } = await done;
  assert.equal(code, 413);
  assert.match(out.error, /too long/);
});

test("a download write error is reported instead of crashing or hanging", async () => {
  const dir = scratch();
  try {
    const body = Buffer.from("model bytes");
    const model = { name: "m.bin", url: "u", size: body.length, sha256: "0" };
    fs.mkdirSync(path.join(dir, "m.bin.part"));
    const breeze = createBreeze({ dir, mic: async () => "unknown", bin: () => null, model, fetchImpl: async () => ({ ok: true, status: 200, body: [body] }) });
    breeze.startDownload();
    let error = null;
    for (let i = 0; i < 40 && !error; i++) {
      await new Promise((r) => setTimeout(r, 50));
      error = (await breeze.status()).model.download?.error;
    }
    assert.equal(typeof error, "string");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("sortEntry resolves when the entries cannot be saved", async () => {
  const dir = scratch();
  try {
    const file = path.join(dir, "file");
    fs.writeFileSync(file, "x");
    const breeze = createBreeze({ dir: path.join(file, "breeze"), mic: async () => "unknown", bin: () => null, sort: async () => '{"items":[{"kind":"task","text":"x"}]}' });
    const entry = { id: "a", transcript: "hi", items: null, sortError: null };
    await breeze.sortEntry(entry);
    assert.ok(entry.items || entry.sortError, "the entry shows a result or the error");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
