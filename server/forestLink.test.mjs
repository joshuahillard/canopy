import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createForestLink } from "./forestLink.mjs";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "team-link-"));

const json = (res, code, obj) => {
  res.writeHead(code, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(obj));
};

function createFakeHost() {
  const calls = { join: 0, activity: [], activityAuth: [], context: 0, proxy: [], state: 0, stream: 0 };
  const state = { org: { name: "Acme", instructions: "Ship." }, plans: [], members: [], comments: [], activity: [] };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    const auth = req.headers.authorization ?? "";
    if (url.pathname === "/v1/join" && req.method === "POST") {
      calls.join++;
      let body = "";
      req.on("data", (c) => { body += c; });
      req.on("end", () => {
        const j = JSON.parse(body);
        json(res, 200, {
          token: "mem-tok",
          member: { id: "m1", name: j.name },
          org: { id: "o1", name: "Acme" },
        });
      });
      return;
    }
    if (url.pathname === "/v1/state" && req.method === "GET") {
      calls.state++;
      if (!auth.startsWith("Bearer ")) return json(res, 401, { error: "auth" });
      json(res, 200, state);
      return;
    }
    if (url.pathname === "/v1/activity" && req.method === "PUT") {
      calls.activityAuth.push(auth);
      let body = "";
      req.on("data", (c) => { body += c; });
      req.on("end", () => {
        calls.activity.push(JSON.parse(body));
        res.writeHead(204);
        res.end();
      });
      return;
    }
    if (url.pathname === "/v1/context" && req.method === "GET") {
      calls.context++;
      if (!auth.startsWith("Bearer ")) return json(res, 401, { error: "auth" });
      res.writeHead(200, { "content-type": "text/markdown" });
      res.end("# Team\n\nDo the thing.");
      return;
    }
    if (url.pathname === "/v1/stream" && req.method === "GET") {
      calls.stream++;
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(`event: state\ndata: ${JSON.stringify(state)}\n\n`);
      req.on("close", () => res.destroy());
      return;
    }
    if (url.pathname.startsWith("/v1/plans") || url.pathname === "/v1/org") {
      calls.proxy.push({ path: url.pathname, method: req.method, auth });
      json(res, 200, { ok: true, path: url.pathname });
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const listen = () => new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve(`http://127.0.0.1:${server.address().port}`));
  });
  const close = () => new Promise((resolve) => server.close(resolve));
  return { listen, close, calls, state, server };
}

const readBody = (req, res, cb) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const text = Buffer.concat(chunks).toString("utf8");
    let body = {};
    if (text.trim()) {
      try { body = JSON.parse(text); } catch { return json(res, 400, { error: "bad JSON" }); }
    }
    cb(body);
  });
};

const request = (link, method, pathname, body) => new Promise((resolve, reject) => {
  const payload = body ? JSON.stringify(body) : "";
  const req = http.request({
    host: "127.0.0.1",
    port: 0,
    path: pathname,
    method,
    headers: body ? { "content-type": "application/json", "content-length": Buffer.byteLength(payload) } : {},
  }, (res) => {
    const chunks = [];
    res.on("data", (c) => chunks.push(c));
    res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString("utf8"), type: res.headers["content-type"] }));
  });
  req.on("error", reject);
  if (payload) req.write(payload);
  req.end();
});

const flush = () => new Promise((r) => setImmediate(r));

function handleWait(link, req, res, url, ctx) {
  return new Promise((resolve, reject) => {
    const stub = {
      ...res,
      writeHead: res.writeHead ?? (() => {}),
      end: (b) => { try { resolve(b); } catch (e) { reject(e); } },
    };
    if (!link.handle(req, stub, url, ctx)) reject(new Error("unhandled"));
  });
}

async function withHarness(hostBase, fn) {
  const dir = tmp();
  const file = path.join(dir, "forest.json");
  let time = 1_000_000;
  const link = createForestLink({ file, now: () => time, fetchImpl: globalThis.fetch });
  const j = (res, code, obj) => json(res, code, obj);
  try {
    await fn({ dir, file, link, j, readBody, hostBase, bump: (ms) => { time += ms; } });
  } finally {
    link.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("join, leave, and share update forest.json with mode 0600", async () => {
  const host = createFakeHost();
  const hostBase = await host.listen();
  try {
    await withHarness(hostBase, async ({ file, link, j, readBody, hostBase: base }) => {
      let out;
      const joinBody = await handleWait(link, {
        method: "POST",
        headers: {},
        on: (ev, fn) => { if (ev === "data") fn(Buffer.from(JSON.stringify({ hostUrl: base, code: "abc", name: "Jo" }))); if (ev === "end") fn(); },
      }, {}, new URL("http://x/api/forest/join"), { json: j, readBody });
      out = JSON.parse(joinBody);

      assert.equal(host.calls.join, 1);
      assert.equal(fs.existsSync(file), true);
      if (process.platform !== "win32") assert.equal(fs.statSync(file).mode & 0o777, 0o600);
      const saved = JSON.parse(fs.readFileSync(file, "utf8"));
      assert.equal(saved.orgName, "Acme");
      assert.ok(out.linked);

      out = JSON.parse(await handleWait(link, { method: "PUT", headers: {}, on: (ev, fn) => { if (ev === "data") fn(Buffer.from(JSON.stringify({ projects: ["canopy", "other"] }))); if (ev === "end") fn(); } },
        {}, new URL("http://x/api/forest/share"), { json: j, readBody }));
      assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")).shareProjects, ["canopy", "other"]);

      out = JSON.parse(await handleWait(link, { method: "DELETE", headers: {}, on: () => {} }, {}, new URL("http://x/api/forest"), { json: j, readBody }));
      assert.equal(fs.existsSync(file), false);
      assert.ok(fs.existsSync(`${file}.bak`));
      assert.equal(out.linked, false);
    });
  } finally {
    await host.close();
  }
});

test("activity share filter, field allowlist, debounce, and auth header", async (t) => {
  const host = createFakeHost();
  const hostBase = await host.listen();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await withHarness(hostBase, async ({ file, link }) => {
      fs.writeFileSync(file, JSON.stringify({
        hostUrl: hostBase, token: "mem-tok", memberId: "m1", orgName: "Acme", shareProjects: ["canopy"],
      }, null, 2));
      const summaries = {
        a: {
          session_id: "s1", project: "canopy", status: "working", ask: "Fix Forest",
          model: "opus", last_seen: "2026-01-01T00:00:00Z",
          current_tool: { name: "Read" },
          tool_input: "secret", last_message: "nope", trail: [{ kind: "ask", text: "x" }],
        },
        b: { session_id: "s2", project: "private", status: "idle", ask: "hidden", model: "x", last_seen: "2026-01-01T00:01:00Z" },
      };
      link.noteEvent({ session_id: "s1" }, summaries);
      link.noteEvent({ session_id: "s1" }, summaries);
      assert.equal(host.calls.activity.length, 0);
      t.mock.timers.tick(4999);
      assert.equal(host.calls.activity.length, 0);
      t.mock.timers.tick(1);
      for (let i = 0; i < 30 && host.calls.activity.length < 1; i++) await flush();
      assert.equal(host.calls.activity.length, 1);
      const sess = host.calls.activity[0].sessions;
      assert.equal(sess.length, 1);
      assert.equal(sess[0].sessionId, "s1");
      assert.equal(sess[0].prompt, "Fix Forest");
      assert.equal(sess[0].tool, "Read");
      assert.equal(sess[0].title, "Fix Forest");
      assert.equal("tool_input" in sess[0], false);
      assert.equal("last_message" in sess[0], false);
      assert.equal("trail" in sess[0], false);
      assert.deepEqual(host.calls.activityAuth, ["Bearer mem-tok"]);
    });
  } finally {
    t.mock.timers.reset();
    await host.close();
  }
});

test("context cache, offline fallback, and pass-through auth", async () => {
  const host = createFakeHost();
  const hostBase = await host.listen();
  try {
    await withHarness(hostBase, async ({ file, link, j, readBody, bump }) => {
      fs.writeFileSync(file, JSON.stringify({ hostUrl: hostBase, token: "mem-tok", memberId: "m1", orgName: "Acme", shareProjects: [] }));
      const text1 = await link.context();
      assert.match(text1, /Do the thing/);
      assert.equal(host.calls.context, 1);
      bump(30_000);
      const text2 = await link.context();
      assert.equal(text2, text1);
      assert.equal(host.calls.context, 1);
      bump(31_000);
      await host.close();
      const text3 = await link.context();
      assert.equal(text3, text1);
      assert.ok(fs.existsSync(path.join(path.dirname(file), "forest-context.md")));

      const hostBase2 = await host.listen();
      link.close();
      fs.writeFileSync(file, JSON.stringify({ hostUrl: hostBase2, token: "mem-tok", memberId: "m1", orgName: "Acme", shareProjects: [] }));
      const link2 = createForestLink({ file, now: () => time, fetchImpl: globalThis.fetch });
      await handleWait(link2, { method: "PATCH", headers: {}, on: (ev, fn) => { if (ev === "data") fn(Buffer.from("{}")); if (ev === "end") fn(); } },
        {}, new URL("http://x/api/forest/plans/p1"), { json: j, readBody });
      link2.close();
      assert.equal(host.calls.proxy.length, 1);
      assert.equal(host.calls.proxy[0].auth, "Bearer mem-tok");
      assert.equal(host.calls.proxy[0].path, "/v1/plans/p1");
    });
  } finally {
    await host.close();
  }
});

test("close does not schedule stream reconnect", async (t) => {
  const host = createFakeHost();
  const hostBase = await host.listen();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await withHarness(hostBase, async ({ file, link }) => {
      fs.writeFileSync(file, JSON.stringify({ hostUrl: hostBase, token: "mem-tok", memberId: "m1", orgName: "Acme", shareProjects: [] }));
      link.connect();
      for (let i = 0; i < 20; i++) await flush();
      link.close();
      t.mock.timers.tick(60_000);
      const streamsBefore = host.calls.stream;
      await flush();
      assert.equal(host.calls.stream, streamsBefore);
    });
  } finally {
    t.mock.timers.reset();
    await host.close();
  }
});

test("stream end schedules reconnect", async (t) => {
  const host = createFakeHost();
  const hostBase = await host.listen();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await withHarness(hostBase, async ({ file, link }) => {
      fs.writeFileSync(file, JSON.stringify({ hostUrl: hostBase, token: "mem-tok", memberId: "m1", orgName: "Acme", shareProjects: [] }));
      link.connect();
      for (let i = 0; i < 20; i++) await flush();
      host.server.closeAllConnections();
      for (let i = 0; i < 20; i++) await flush();
      t.mock.timers.tick(1000);
      for (let i = 0; i < 20; i++) await flush();
      assert.ok(host.calls.stream >= 2);
    });
  } finally {
    t.mock.timers.reset();
    await host.close();
  }
});

test("join resets cached context and host state", async () => {
  const host = createFakeHost();
  const hostBase = await host.listen();
  try {
    await withHarness(hostBase, async ({ dir, file, link, j, readBody, hostBase: base }) => {
      fs.writeFileSync(file, JSON.stringify({ hostUrl: base, token: "mem-tok", memberId: "m1", orgName: "Acme", shareProjects: [] }));
      link.connect();
      const ctxPath = path.join(dir, "forest-context.md");
      fs.writeFileSync(ctxPath, "stale");
      await link.context();
      const host2 = createFakeHost();
      host2.state.org.name = "Other";
      const base2 = await host2.listen();
      await handleWait(link, {
        method: "POST",
        headers: {},
        on: (ev, fn) => { if (ev === "data") fn(Buffer.from(JSON.stringify({ hostUrl: base2, code: "abc", name: "Jo" }))); if (ev === "end") fn(); },
      }, {}, new URL("http://x/api/forest/join"), { json: j, readBody });
      assert.equal(fs.existsSync(ctxPath), false);
      assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).hostUrl, base2);
      await host2.close();
    });
  } finally {
    await host.close();
  }
});

test("linked caches forest.json across calls", async () => {
  const host = createFakeHost();
  const hostBase = await host.listen();
  try {
    await withHarness(hostBase, async ({ file, link }) => {
      fs.writeFileSync(file, JSON.stringify({ hostUrl: hostBase, token: "mem-tok", memberId: "m1", orgName: "Acme", shareProjects: [] }));
      assert.ok(link.linked());
      const reads = fs.readFileSync;
      let count = 0;
      fs.readFileSync = (...args) => {
        if (args[0] === file) count++;
        return reads(...args);
      };
      try {
        assert.ok(link.linked());
        assert.ok(link.linked());
        assert.equal(count, 0);
      } finally {
        fs.readFileSync = reads;
      }
    });
  } finally {
    await host.close();
  }
});

test("clears host activity when share list becomes empty", async (t) => {
  const host = createFakeHost();
  const hostBase = await host.listen();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await withHarness(hostBase, async ({ file, link, j, readBody }) => {
      fs.writeFileSync(file, JSON.stringify({ hostUrl: hostBase, token: "mem-tok", memberId: "m1", orgName: "Acme", shareProjects: ["canopy"] }));
      link.noteEvent({}, { a: { session_id: "s1", project: "canopy", status: "working", ask: "x", last_seen: "t" } });
      t.mock.timers.tick(5000);
      for (let i = 0; i < 30; i++) await flush();
      assert.equal(host.calls.activity.length, 1);
      await handleWait(link, { method: "PUT", headers: {}, on: (ev, fn) => { if (ev === "data") fn(Buffer.from(JSON.stringify({ projects: [] }))); if (ev === "end") fn(); } },
        {}, new URL("http://x/api/forest/share"), { json: j, readBody });
      await link.flushActivity();
      assert.equal(host.calls.activity.length, 2);
      assert.deepEqual(host.calls.activity[1].sessions, []);
    });
  } finally {
    t.mock.timers.reset();
    await host.close();
  }
});


test("activity keeps the 50 newest sessions and matches worktrees and subfolders to the shared repo", async (t) => {
  const host = createFakeHost();
  const hostBase = await host.listen();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const scratch = tmp();
  try {
    const repo = path.join(scratch, "canopy");
    fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
    fs.mkdirSync(path.join(repo, "web"));
    const wt = path.join(scratch, "worktrees", "feat-x");
    fs.mkdirSync(wt, { recursive: true });
    fs.writeFileSync(path.join(wt, ".git"), `gitdir: ${repo.replace(/\\/g, "/")}/.git/worktrees/feat-x
`);
    await withHarness(hostBase, async ({ file, link }) => {
      fs.writeFileSync(file, JSON.stringify({ hostUrl: hostBase, token: "mem-tok", memberId: "m1", orgName: "Acme", shareProjects: ["canopy"] }));
      const s = {};
      for (let i = 0; i < 60; i++) s["k" + i] = { session_id: "s" + i, project: "canopy", status: "idle", ask: "x", last_seen: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString() };
      s.sub = { session_id: "sub", cwd: path.join(repo, "web"), project: "web", status: "idle", ask: "x", last_seen: "2026-02-01T00:00:00Z" };
      s.tree = { session_id: "tree", cwd: wt, project: "feat-x", status: "idle", ask: "x", last_seen: "2026-02-01T00:01:00Z" };
      s.other = { session_id: "other", cwd: scratch, project: path.basename(scratch), status: "idle", ask: "x", last_seen: "2026-03-01T00:00:00Z" };
      link.noteEvent({}, s);
      t.mock.timers.tick(5000);
      for (let i = 0; i < 30 && host.calls.activity.length < 1; i++) await flush();
      const ids = host.calls.activity[0].sessions.map((x) => x.sessionId);
      assert.equal(ids.length, 50);
      assert.deepEqual(ids.slice(0, 2), ["tree", "sub"]);
      assert.ok(ids.includes("s59"));
      assert.ok(!ids.includes("s0"));
      assert.ok(!ids.includes("other"));
    });
  } finally {
    t.mock.timers.reset();
    await host.close();
    fs.rmSync(scratch, { recursive: true, force: true });
  }
});

test("an empty snapshot is pushed after start so the host clears stale rows", async (t) => {
  const host = createFakeHost();
  const hostBase = await host.listen();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await withHarness(hostBase, async ({ file, link }) => {
      fs.writeFileSync(file, JSON.stringify({ hostUrl: hostBase, token: "mem-tok", memberId: "m1", orgName: "Acme", shareProjects: ["canopy"] }));
      link.connect();
      for (let i = 0; i < 20; i++) await flush();
      t.mock.timers.tick(5000);
      for (let i = 0; i < 30 && host.calls.activity.length < 1; i++) await flush();
      assert.equal(host.calls.activity.length, 1);
      assert.deepEqual(host.calls.activity[0].sessions, []);
    });
  } finally {
    t.mock.timers.reset();
    await host.close();
  }
});

test("a stream that goes silent for 60 s is dropped and reopened", async (t) => {
  const host = createFakeHost();
  const hostBase = await host.listen();
  t.mock.timers.enable({ apis: ["setTimeout"] });
  try {
    await withHarness(hostBase, async ({ file, link }) => {
      fs.writeFileSync(file, JSON.stringify({ hostUrl: hostBase, token: "mem-tok", memberId: "m1", orgName: "Acme", shareProjects: [] }));
      link.connect();
      for (let i = 0; i < 20; i++) await flush();
      assert.equal(host.calls.stream, 1);
      t.mock.timers.tick(60_000);
      for (let i = 0; i < 20; i++) await flush();
      t.mock.timers.tick(1000);
      for (let i = 0; i < 20; i++) await flush();
      assert.equal(host.calls.stream, 2);
    });
  } finally {
    t.mock.timers.reset();
    await host.close();
  }
});

const okRes = (obj, status = 200) => ({ ok: status < 400, status, statusText: "", text: async () => (obj === undefined ? "" : JSON.stringify(obj)) });
const writeLinkFile = (file) => fs.writeFileSync(file, JSON.stringify({ hostUrl: "http://host.invalid", token: "t", memberId: "m1", orgName: "Acme", shareProjects: ["canopy"] }));
const sums = { a: { session_id: "s1", project: "canopy", status: "working", ask: "x", last_seen: "2026-01-01T00:00:00Z" } };

function joinCall(link, payload) {
  return new Promise((resolve) => {
    const req = { method: "POST", headers: {}, on: (ev, fn) => { if (ev === "data") fn(Buffer.from(JSON.stringify(payload))); if (ev === "end") fn(); } };
    link.handle(req, {}, new URL("http://x/api/forest/join"), { json: (_r, code, obj) => resolve({ code, obj }), readBody });
  });
}

test("a hung host times out", async () => {
  const dir = tmp();
  const file = path.join(dir, "forest.json");
  writeLinkFile(file);
  const fetchImpl = (_u, init) => new Promise((_res, rej) => {
    init.signal.addEventListener("abort", () => rej(init.signal.reason));
  });
  const link = createForestLink({ file, fetchImpl, hostTimeoutMs: 50 });
  try {
    link.noteEvent({}, sums);
    await assert.rejects(link.flushActivity(), (e) => e.status === 502);
  } finally {
    link.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a failed push is retried with a growing wait", async (t) => {
  const dir = tmp();
  const file = path.join(dir, "forest.json");
  writeLinkFile(file);
  let calls = 0;
  const fetchImpl = async () => { calls++; if (calls === 1) throw new Error("down"); return okRes(undefined, 204); };
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const link = createForestLink({ file, fetchImpl });
  try {
    link.noteEvent({}, sums);
    t.mock.timers.tick(5000);
    for (let i = 0; i < 20; i++) await flush();
    assert.equal(calls, 1);
    t.mock.timers.tick(5000);
    for (let i = 0; i < 20; i++) await flush();
    assert.equal(calls, 1, "the retry waits longer than the first push");
    t.mock.timers.tick(5000);
    for (let i = 0; i < 20; i++) await flush();
    assert.equal(calls, 2);
    link.close();
    t.mock.timers.tick(60_000);
    for (let i = 0; i < 20; i++) await flush();
    assert.equal(calls, 2);
  } finally {
    t.mock.timers.reset();
    link.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("join with a bad hostUrl is 400", async () => {
  const dir = tmp();
  const file = path.join(dir, "forest.json");
  const link = createForestLink({ file, fetchImpl: async () => okRes({ token: "x" }) });
  try {
    for (const hostUrl of ["foo", "ftp://h.example"]) {
      const { code } = await joinCall(link, { hostUrl, code: "abc", name: "Jo" });
      assert.equal(code, 400);
    }
    assert.equal(fs.existsSync(file), false);
  } finally {
    link.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("join reply without a token saves nothing", async () => {
  const dir = tmp();
  const file = path.join(dir, "forest.json");
  const link = createForestLink({ file, fetchImpl: async () => okRes({ member: { id: "m1" } }) });
  try {
    const { code } = await joinCall(link, { hostUrl: "http://h.example", code: "abc", name: "Jo" });
    assert.equal(code, 502);
    assert.equal(fs.existsSync(file), false);
  } finally {
    link.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a host that redirects the join request is not followed", async () => {
  let landed = 0;
  const target = http.createServer((req, res) => { landed++; res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ token: "t", memberId: "m", orgName: "X" })); });
  await new Promise((r) => target.listen(0, "127.0.0.1", r));
  const redirector = http.createServer((req, res) => { res.writeHead(307, { location: `http://127.0.0.1:${target.address().port}/v1/join` }); res.end(); });
  await new Promise((r) => redirector.listen(0, "127.0.0.1", r));
  try {
    await withHarness("", async ({ file, link, j, readBody }) => {
      const body = await handleWait(link, {
        method: "POST",
        headers: {},
        on: (ev, fn) => { if (ev === "data") fn(Buffer.from(JSON.stringify({ hostUrl: `http://127.0.0.1:${redirector.address().port}`, code: "abc", name: "Jo" }))); if (ev === "end") fn(); },
      }, {}, new URL("http://x/api/forest/join"), { json: j, readBody });
      assert.match(JSON.parse(body).error, /unreachable/);
      assert.equal(landed, 0);
      assert.equal(fs.existsSync(file), false);
    });
  } finally { redirector.close(); target.close(); }
});
