import test from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { createBus, createParser } from "./redisBus.mjs";

function bulk(s) {
  return `$${Buffer.byteLength(s)}\r\n${s}\r\n`;
}
function arr(items) {
  return `*${items.length}\r\n${items.join("")}`;
}

async function fakeRedis({ password, splitMessages = false } = {}) {
  const sockets = new Set();
  const subs = new Map();
  const log = [];
  const server = net.createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => {
      sockets.delete(socket);
      for (const set of subs.values()) set.delete(socket);
    });
    socket.on("error", () => {});
    let buf = "";
    let authed = !password;
    socket.on("data", (d) => {
      buf += d.toString();
      for (;;) {
        const m = /^\*(\d+)\r\n/.exec(buf);
        if (!m) return;
        let p = m[0].length;
        const args = [];
        for (let i = 0; i < Number(m[1]); i++) {
          const h = /^\$(\d+)\r\n/.exec(buf.slice(p));
          if (!h) return;
          const start = p + h[0].length;
          const len = Number(h[1]);
          if (buf.length < start + len + 2) return;
          args.push(buf.slice(start, start + len));
          p = start + len + 2;
        }
        buf = buf.slice(p);
        log.push(args);
        const cmd = args[0].toUpperCase();
        if (cmd === "AUTH") {
          authed = args[args.length - 1] === password;
          socket.write(authed ? "+OK\r\n" : "-WRONGPASS bad\r\n");
        } else if (!authed) {
          socket.write("-NOAUTH required\r\n");
        } else if (cmd === "SUBSCRIBE") {
          args.slice(1).forEach((ch, i) => {
            if (!subs.has(ch)) subs.set(ch, new Set());
            subs.get(ch).add(socket);
            socket.write(arr(["$9\r\nsubscribe\r\n", bulk(ch), `:${i + 1}\r\n`]));
          });
        } else if (cmd === "UNSUBSCRIBE") {
          subs.get(args[1])?.delete(socket);
          socket.write(arr(["$11\r\nunsubscribe\r\n", bulk(args[1]), ":0\r\n"]));
        } else if (cmd === "PUBLISH") {
          const targets = [...(subs.get(args[1]) || [])];
          const frame = arr(["$7\r\nmessage\r\n", bulk(args[1]), bulk(args[2])]);
          for (const s of targets) {
            if (splitMessages) {
              s.write(frame.slice(0, 10));
              setTimeout(() => s.write(frame.slice(10)), 20);
            } else s.write(frame);
          }
          socket.write(`:${targets.length}\r\n`);
        } else socket.write("+OK\r\n");
      }
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return {
    port: server.address().port,
    log,
    dropAll: () => sockets.forEach((s) => s.destroy()),
    close: () => new Promise((r) => { sockets.forEach((s) => s.destroy()); server.close(r); }),
  };
}

const until = async (fn, ms = 4000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  assert.fail("timed out");
};

test("rejects unsupported schemes", async () => {
  await assert.rejects(() => createBus("http://localhost:6379"), /scheme/);
  await assert.rejects(() => createBus("nats://x"), /scheme/);
});

test("parser handles split chunks and nested replies", () => {
  const out = [];
  const feed = createParser((r) => out.push(r));
  const wire = Buffer.from("+OK\r\n:42\r\n$-1\r\n-ERR no\r\n" + arr(["$7\r\nmessage\r\n", bulk("c"), bulk("héllo")]));
  for (let i = 0; i < wire.length; i++) feed(wire.subarray(i, i + 1));
  assert.equal(out[0], "OK");
  assert.equal(out[1], 42);
  assert.equal(out[2], null);
  assert.ok(out[3] instanceof Error);
  assert.deepEqual(out[4], ["message", "c", "héllo"]);
});

test("publish fans out to subscribers across channels, with AUTH", async () => {
  const srv = await fakeRedis({ password: "pw" });
  const url = `redis://user:pw@127.0.0.1:${srv.port}/2`;
  const a = await createBus(url);
  const b = await createBus(url);
  const got = [];
  const unsubA = a.subscribe("one", (m) => got.push(["a1", m]));
  a.subscribe("one", (m) => got.push(["a2", m]));
  b.subscribe("two", (m) => got.push(["b", m]));
  await until(() => srv.log.filter((c) => c[0] === "SUBSCRIBE").length >= 2);
  assert.equal(await b.publish("one", "hello"), 1);
  await a.publish("two", "world");
  await until(() => got.length === 3);
  assert.deepEqual(got.sort(), [["a1", "hello"], ["a2", "hello"], ["b", "world"]]);
  assert.deepEqual(srv.log.find((c) => c[0] === "AUTH"), ["AUTH", "user", "pw"]);
  assert.ok(srv.log.some((c) => c[0] === "SELECT" && c[1] === "2"));
  unsubA();
  await a.close();
  await b.close();
  await srv.close();
});

test("handles message frames split across TCP chunks", async () => {
  const srv = await fakeRedis({ splitMessages: true });
  const bus = await createBus(`redis://127.0.0.1:${srv.port}`);
  const got = [];
  bus.subscribe("ch", (m) => got.push(m));
  await until(() => srv.log.some((c) => c[0] === "SUBSCRIBE"));
  await bus.publish("ch", "split-me");
  await until(() => got.length === 1);
  assert.deepEqual(got, ["split-me"]);
  await bus.close();
  await srv.close();
});

test("reconnects and re-subscribes after the connection drops", async () => {
  const srv = await fakeRedis();
  const bus = await createBus(`redis://127.0.0.1:${srv.port}`);
  const got = [];
  bus.subscribe("x", (m) => got.push(m));
  bus.subscribe("y", (m) => got.push(m));
  await until(() => srv.log.filter((c) => c[0] === "SUBSCRIBE").length >= 2);
  const before = srv.log.length;
  srv.dropAll();
  await until(() => srv.log.slice(before).filter((c) => c[0] === "SUBSCRIBE").length >= 1);
  await new Promise((r) => setTimeout(r, 50));
  await bus.publish("x", "after");
  await bus.publish("y", "after2");
  await until(() => got.length === 2);
  assert.deepEqual(got.sort(), ["after", "after2"]);
  await bus.close();
  await srv.close();
});

test("custom connect override is used", async () => {
  const srv = await fakeRedis();
  let used = 0;
  const bus = await createBus("redis://ignored:1", {
    connect: () => {
      used++;
      return net.connect({ host: "127.0.0.1", port: srv.port });
    },
  });
  assert.equal(await bus.publish("c", "m"), 0);
  assert.equal(used, 1);
  await bus.close();
  await srv.close();
});

test("subscribe during a subscriber outage does not dial a second connection", async () => {
  const srv = await fakeRedis();
  let used = 0;
  let down = false;
  const bus = await createBus("redis://ignored:1", {
    connect: () => {
      used++;
      return net.connect({ host: "127.0.0.1", port: down ? 1 : srv.port });
    },
  });
  const got = [];
  bus.subscribe("x", (m) => got.push(m));
  await until(() => srv.log.some((c) => c[0] === "SUBSCRIBE"));
  down = true;
  srv.dropAll();
  await until(() => used === 2);
  bus.subscribe("z", (m) => got.push(m));
  assert.equal(used, 2);
  down = false;
  await until(() => srv.log.some((c) => c[0] === "SUBSCRIBE" && c.includes("z")));
  await new Promise((r) => setTimeout(r, 50));
  await bus.publish("z", "once");
  await until(() => got.length >= 1);
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(got, ["once"]);
  await bus.close();
  await srv.close();
});
