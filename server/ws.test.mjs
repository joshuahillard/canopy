import test from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { acceptWebSocket } from "./ws.mjs";

const open = () => {
  const socket = new PassThrough();
  const out = [];
  // What the server writes is captured, never fed back in as if the browser sent it.
  socket.write = (d) => { out.push(Buffer.from(d)); return true; };
  const ws = acceptWebSocket({ headers: { upgrade: "websocket", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==" } }, socket);
  return { socket, ws, out };
};
const masked = (opcode, payload, fin = true) => {
  const head = payload.length < 126 ? Buffer.from([(fin ? 0x80 : 0) | opcode, 0x80 | payload.length]) : Buffer.from([(fin ? 0x80 : 0) | opcode, 0x80 | 126, payload.length >> 8, payload.length & 255]);
  return Buffer.concat([head, Buffer.alloc(4), payload]);
};
const closeCode = (out) => { const f = out.at(-1); return f[0] === 0x88 ? f.readUInt16BE(2) : null; };

test("a small text frame is delivered", () => {
  const { ws, socket } = open();
  const got = [];
  ws.on("message", (m) => got.push(m));
  socket.emit("data", masked(1, Buffer.from("hi")));
  assert.deepEqual(got, ["hi"]);
});

test("a frame declaring more than 1 MiB closes with 1009 and destroys the socket", () => {
  const { ws, socket, out } = open();
  let closed = false;
  ws.on("close", () => { closed = true; });
  const head = Buffer.alloc(14);
  head[0] = 0x81; head[1] = 0x80 | 127;
  head.writeBigUInt64BE(BigInt(2 << 20), 2);
  socket.emit("data", head);
  assert.equal(closeCode(out), 1009);
  assert.equal(socket.destroyed, true);
  assert.equal(closed, true);
  assert.equal(ws.open, false);
});

test("fragments totalling more than 1 MiB close with 1009 and stop buffering", () => {
  const { ws, socket, out } = open();
  const got = [];
  ws.on("message", (m) => got.push(m));
  const chunk = Buffer.alloc(60000, 97);
  const big = (opcode) => { const h = Buffer.from([opcode, 0x80 | 126, chunk.length >> 8, chunk.length & 255, 0, 0, 0, 0]); return Buffer.concat([h, chunk]); };
  socket.emit("data", big(0x01));
  for (let i = 0; i < 20 && !socket.destroyed; i++) socket.emit("data", big(0x00));
  assert.equal(socket.destroyed, true);
  assert.equal(closeCode(out), 1009);
  assert.deepEqual(got, []);
  const writes = out.length;
  socket.emit("data", big(0x00));
  assert.equal(out.length, writes);
});

test("an unmasked client frame closes with 1002 and is never delivered", () => {
  const { ws, socket, out } = open();
  const got = [];
  ws.on("message", (m) => got.push(m));
  socket.emit("data", Buffer.concat([Buffer.from([0x81, 2]), Buffer.from("hi")]));
  assert.deepEqual(got, []);
  assert.equal(closeCode(out), 1002);
  assert.equal(ws.open, false);
});

test("a client that stops reading is dropped once the write backlog passes 4 MiB", () => {
  const { ws, socket, out } = open();
  let closed = false;
  ws.on("close", () => { closed = true; });
  Object.defineProperty(socket, "writableLength", { value: 5 << 20 });
  ws.send("x");
  assert.equal(out.length, 1); // only the 101 handshake
  assert.equal(socket.destroyed, true);
  assert.equal(closed, true);
});
