import { EventEmitter } from "node:events";
import { createHash } from "node:crypto";

const MAX_PAYLOAD = 1 << 20;
const MAX_BACKLOG = 4 << 20;
const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function frame(opcode, payload) {
  const len = payload.length;
  let head;
  if (len < 126) head = Buffer.from([0x80 | opcode, len]);
  else if (len < 65536) {
    head = Buffer.alloc(4);
    head[0] = 0x80 | opcode;
    head[1] = 126;
    head.writeUInt16BE(len, 2);
  } else {
    head = Buffer.alloc(10);
    head[0] = 0x80 | opcode;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([head, payload]);
}

export function acceptWebSocket(req, socket) {
  const key = req.headers["sec-websocket-key"];
  if (String(req.headers.upgrade || "").toLowerCase() !== "websocket" || !key) {
    socket.write("HTTP/1.1 400 Bad Request\r\n\r\n");
    socket.destroy();
    return null;
  }
  const accept = createHash("sha1").update(key + GUID).digest("base64");
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );

  const ws = new EventEmitter();
  ws.open = true;
  let buf = Buffer.alloc(0);
  let parts = [];
  let closed = false;

  const finish = () => {
    if (closed) return;
    closed = true;
    ws.open = false;
    ws.emit("close");
  };
  const write = (data) => {
    if (socket.destroyed || !socket.writable) return;
    // A client that stopped reading would make the server buffer without limit.
    if (socket.writableLength > MAX_BACKLOG) { socket.destroy(); return finish(); }
    socket.write(data);
  };
  ws.send = (text) => {
    if (ws.open) write(frame(0x1, Buffer.from(String(text))));
  };
  ws.close = (code = 1000) => {
    if (!ws.open) return;
    const p = Buffer.alloc(2);
    p.writeUInt16BE(code);
    write(frame(0x8, p));
    ws.open = false;
    socket.end();
    finish();
  };

  let partsSize = 0;
  const abort = (code) => {
    buf = Buffer.alloc(0);
    parts = [];
    partsSize = 0;
    if (ws.open) {
      const p = Buffer.alloc(2);
      p.writeUInt16BE(code);
      write(frame(0x8, p));
    }
    ws.open = false;
    socket.destroy();
    finish();
  };

  const parse = () => {
    if (closed) return;
    for (;;) {
      if (buf.length < 2) return;
      const fin = (buf[0] & 0x80) !== 0;
      const opcode = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      // RFC 6455: every frame from a browser is masked; an unmasked one is a protocol error.
      if (!masked) return abort(1002);
      let len = buf[1] & 0x7f;
      let off = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        off = 10;
      }
      if (len > MAX_PAYLOAD || partsSize + len > MAX_PAYLOAD) return abort(1009);
      const total = off + (masked ? 4 : 0) + len;
      if (buf.length < total) return;
      let payload = buf.subarray(masked ? off + 4 : off, total);
      if (masked) {
        const mask = buf.subarray(off, off + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }
      buf = buf.subarray(total);
      if (opcode === 0x8) {
        if (ws.open) {
          write(frame(0x8, payload.subarray(0, 2)));
          ws.open = false;
          socket.end();
        }
        finish();
        return;
      } else if (opcode === 0x9) write(frame(0xa, payload));
      else if (opcode === 0x1 || (opcode === 0x0 && parts.length)) {
        parts.push(payload);
        partsSize += payload.length;
        if (fin) {
          partsSize = 0;
          const text = Buffer.concat(parts).toString("utf8");
          parts = [];
          ws.emit("message", text);
        }
      } else if (opcode === 0x2) { parts = []; partsSize = 0; }
    }
  };

  socket.on("data", (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    parse();
  });
  socket.on("error", finish);
  socket.on("end", finish);
  socket.on("close", finish);
  return ws;
}
