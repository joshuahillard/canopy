import net from "node:net";
import tls from "node:tls";

const CRLF = Buffer.from("\r\n");

function encodeCommand(args) {
  const parts = [Buffer.from(`*${args.length}\r\n`)];
  for (const a of args) {
    const b = Buffer.isBuffer(a) ? a : Buffer.from(String(a));
    parts.push(Buffer.from(`$${b.length}\r\n`), b, CRLF);
  }
  return Buffer.concat(parts);
}

export function createParser(onReply) {
  let buf = Buffer.alloc(0);

  function parse(pos) {
    if (pos >= buf.length) return null;
    const eol = buf.indexOf(CRLF, pos);
    if (eol < 0) return null;
    const type = String.fromCharCode(buf[pos]);
    const line = buf.toString("utf8", pos + 1, eol);
    const next = eol + 2;
    switch (type) {
      case "+":
        return { value: line, end: next };
      case "-":
        return { value: new Error(line), end: next };
      case ":":
        return { value: Number(line), end: next };
      case "$": {
        const len = Number(line);
        if (len < 0) return { value: null, end: next };
        if (buf.length < next + len + 2) return null;
        return { value: buf.toString("utf8", next, next + len), end: next + len + 2 };
      }
      case "*": {
        const n = Number(line);
        if (n < 0) return { value: null, end: next };
        const items = [];
        let p = next;
        for (let i = 0; i < n; i++) {
          const r = parse(p);
          if (!r) return null;
          items.push(r.value);
          p = r.end;
        }
        return { value: items, end: p };
      }
      default:
        throw new Error(`Bad RESP type byte ${type}`);
    }
  }

  return (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      const r = parse(0);
      if (!r) return;
      buf = buf.subarray(r.end);
      onReply(r.value);
    }
  };
}

function parseUrl(url) {
  const u = new URL(url);
  if (u.protocol !== "redis:" && u.protocol !== "rediss:") {
    throw new Error(`Unsupported bus URL scheme "${u.protocol.replace(":", "")}": use redis:// or rediss://`);
  }
  const db = u.pathname.length > 1 ? Number(u.pathname.slice(1)) : 0;
  return {
    tls: u.protocol === "rediss:",
    host: u.hostname,
    port: Number(u.port) || 6379,
    username: u.username ? decodeURIComponent(u.username) : "",
    password: u.password ? decodeURIComponent(u.password) : "",
    db: Number.isInteger(db) ? db : 0,
  };
}

export async function createBus(url, { connect } = {}) {
  const cfg = parseUrl(url);
  const open =
    connect ||
    (() =>
      cfg.tls
        ? tls.connect({ host: cfg.host, port: cfg.port, servername: cfg.host })
        : net.connect({ host: cfg.host, port: cfg.port }));

  let closed = false;

  // Opens a connection, authenticates, and resolves with a handle once ready.
  function dial(onPush, onLost) {
    return new Promise((resolve, reject) => {
      const socket = open();
      const waiting = [];
      let ready = false;
      const parser = createParser((reply) => {
        if (ready && Array.isArray(reply) && onPush && typeof reply[0] === "string" && /^p?message$/.test(reply[0])) {
          onPush(reply);
        } else if (waiting.length) {
          const w = waiting.shift();
          reply instanceof Error ? w.reject(reply) : w.resolve(reply);
        } else if (onPush) {
          onPush(reply);
        }
      });
      const fail = (err) => {
        for (const w of waiting.splice(0)) w.reject(err);
        if (!ready) reject(err);
        else onLost?.();
      };
      socket.on("data", (c) => {
        try {
          parser(c);
        } catch (err) {
          socket.destroy(err);
        }
      });
      socket.on("error", () => {});
      socket.on("close", () => fail(new Error("Redis connection closed")));
      const send = (...args) =>
        new Promise((res, rej) => {
          waiting.push({ resolve: res, reject: rej });
          socket.write(encodeCommand(args));
        });
      const handle = { socket, send, write: (...args) => socket.write(encodeCommand(args)) };

      const start = async () => {
        if (cfg.password) await send("AUTH", ...(cfg.username ? [cfg.username, cfg.password] : [cfg.password]));
        if (cfg.db) await send("SELECT", cfg.db);
        ready = true;
        resolve(handle);
      };
      const go = () => start().catch((err) => {
        socket.destroy();
        reject(err);
      });
      if (socket.connecting === false || socket.readyState === "open") go();
      else socket.once(cfg.tls && !connect ? "secureConnect" : "connect", go);
    });
  }

  const wait = (ms) => new Promise((r) => setTimeout(r, ms).unref());

  // Pub connection: lazy, reconnects on demand.
  let pub = null;
  let pubPending = null;
  function getPub() {
    if (pub && !pub.socket.destroyed) return Promise.resolve(pub);
    pubPending ||= dial(null, () => {
      pub = null;
    })
      .then((h) => (pub = h))
      .finally(() => {
        pubPending = null;
      });
    return pubPending;
  }

  // Sub connection: keeps a handler map and re-subscribes after reconnect.
  const handlers = new Map();
  let sub = null;
  let subPending = null;
  let backoff = 250;
  let retrying = false;

  function onPush(reply) {
    if (Array.isArray(reply) && reply[0] === "message") {
      for (const h of [...(handlers.get(reply[1]) || [])]) {
        try {
          h(reply[2]);
        } catch {}
      }
    }
  }

  async function reconnect() {
    if (retrying || closed) return;
    retrying = true;
    while (!closed && handlers.size) {
      try {
        sub = await dial(onPush, onSubLost);
        backoff = 250;
        if (closed) {
          sub.socket.destroy();
          break;
        }
        if (handlers.size) sub.write("SUBSCRIBE", ...handlers.keys());
        break;
      } catch {
        await wait(backoff);
        backoff = Math.min(backoff * 2, 10000);
      }
    }
    retrying = false;
  }
  function onSubLost() {
    sub = null;
    reconnect();
  }

  function getSub() {
    if (sub) return Promise.resolve(sub);
    subPending ||= dial(onPush, onSubLost)
      .then((h) => (sub = h))
      .finally(() => {
        subPending = null;
      });
    return subPending;
  }

  return {
    async publish(channel, message) {
      if (closed) throw new Error("Bus is closed");
      const c = await getPub();
      return c.send("PUBLISH", channel, message);
    },
    subscribe(channel, handler) {
      if (closed) throw new Error("Bus is closed");
      let set = handlers.get(channel);
      const first = !set;
      if (first) handlers.set(channel, (set = new Set()));
      set.add(handler);
      // reconnect() subscribes every key in handlers; dialing here would open a second socket.
      if (first && !retrying) {
        getSub()
          .then((c) => c.write("SUBSCRIBE", channel))
          .catch(() => reconnect());
      }
      return () => {
        const s = handlers.get(channel);
        if (!s || !s.delete(handler) || s.size) return;
        handlers.delete(channel);
        if (sub && !closed) sub.write("UNSUBSCRIBE", channel);
      };
    },
    async close() {
      closed = true;
      handlers.clear();
      for (const c of [pub, sub]) c?.socket.destroy();
      pub = sub = null;
    },
  };
}
