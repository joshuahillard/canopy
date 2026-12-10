import "../shared/test-env.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { createServer, cspFor } from "./server.mjs";
import { createAuth } from "./auth.mjs";
import { createClaudeConfig } from "./claudeConfig.mjs";
import { buildCursorArgs } from "./cursorAdapter.mjs";
import { buildSpawnArgs } from "./claudeAdapter.mjs";
import { buildCodexArgs } from "./codexAdapter.mjs";

const listen = (s) => new Promise((r) => s.listen(0, "127.0.0.1", () => r(s.address().port)));
const close = (s) => { s.closeClients(); s.closeAllConnections(); return new Promise((r) => s.close(r)); };

function req(port, method, url, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: "127.0.0.1", port, method, path: url, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      let text = "";
      res.on("data", (c) => { text += c; });
      res.on("end", () => resolve({ status: res.statusCode, text, headers: res.headers }));
    });
    r.on("error", reject);
    r.end(body);
  });
}

async function withServer(opts, fn) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "sec-"));
  const dir = path.join(root, "events");
  const secretsDir = path.join(root, "secrets");
  createAuth(secretsDir).accessToken();
  const access = fs.readFileSync(path.join(secretsDir, "access-token"), "utf8").trim();
  const hook = fs.readFileSync(path.join(secretsDir, "hook-header"), "utf8").trim().split(": ")[1];
  const server = createServer({ dataDir: dir, secretsDir, ...opts });
  const port = await listen(server);
  try { await fn({ port, access, hook, dir }); }
  finally {
    await close(server);
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("security fixtures do not share sibling configuration", async () => {
  await withServer({}, async ({ port }) => {
    const changed = await req(port, "PUT", "/api/setup", {
      headers: { "content-type": "application/json" }, body: JSON.stringify({ user: "security-fixture-owner" }),
    });
    assert.equal(changed.status, 200);
    await withServer({}, async ({ port: otherPort }) => {
      const setup = JSON.parse((await req(otherPort, "GET", "/api/setup")).text);
      assert.notEqual(setup.user, "security-fixture-owner");
    });
  });
});

test("1. non-local without a token gets 401 on every route family; healthz leaks only ok", async () => {
  await withServer({ isLocal: () => false }, async ({ port, access, hook }) => {
    for (const [m, u] of [["GET", "/api/sessions"], ["GET", "/api/files?cwd=/x"], ["GET", "/api/fs/dirs"], ["GET", "/api/config/mcp"], ["GET", "/api/search?q=a"], ["POST", "/hooks/Stop"], ["GET", "/"]]) {
      assert.equal((await req(port, m, u)).status, 401, `${m} ${u}`);
    }
    const hz = await req(port, "GET", "/healthz");
    assert.equal(hz.status, 200);
    assert.deepEqual(JSON.parse(hz.text), { ok: true });
    assert.notEqual((await req(port, "GET", "/api/sessions", { headers: { "x-canopy-token": access } })).status, 401);
    assert.equal((await req(port, "GET", "/api/sessions", { headers: { "x-canopy-hook-token": hook } })).status, 401);
  });
});

test("2. loopback with proxy headers is not local", async () => {
  await withServer({}, async ({ port, access }) => {
    assert.notEqual((await req(port, "GET", "/api/sessions")).status, 401);
    for (const h of [{ "x-forwarded-for": "203.0.113.9" }, { forwarded: "for=203.0.113.9" }, { "x-real-ip": "203.0.113.9" }]) {
      assert.equal((await req(port, "GET", "/api/sessions", { headers: h })).status, 401, JSON.stringify(h));
      assert.notEqual((await req(port, "GET", "/api/sessions", { headers: { ...h, "x-canopy-token": access } })).status, 401);
    }
  });
});

test("3. cross-site Origin on a state-changing request is 403", async () => {
  await withServer({}, async ({ port }) => {
    const json = { "content-type": "application/json" };
    assert.equal((await req(port, "POST", "/api/sessions", { headers: { ...json, origin: "http://evil.example" }, body: "{}" })).status, 403);
    assert.notEqual((await req(port, "POST", "/api/sessions", { headers: { ...json, origin: `http://127.0.0.1:${port}` }, body: "{}" })).status, 403);
    assert.notEqual((await req(port, "POST", "/api/sessions", { headers: json, body: "{}" })).status, 403);
  });
});

test("4. /api/files and /api/fs/dirs reject malformed paths", async () => {
  await withServer({}, async ({ port }) => {
    for (const cwd of ["a%00b", "relative/dir", "/ok%00bad"]) {
      const r = await req(port, "GET", `/api/files?cwd=${cwd}`);
      assert.equal(r.status, 400, cwd);
      assert.deepEqual(JSON.parse(r.text), { error: "bad cwd" });
    }
    assert.equal((await req(port, "GET", `/api/files?cwd=${encodeURIComponent(path.resolve("/definitely-unknown-folder"))}`)).status, 404);
    const d = await req(port, "GET", `/api/fs/dirs?path=${encodeURIComponent(path.resolve("/") + "a\0b")}`);
    assert.equal(d.status, 400);
  });
});

test("5. leading dash in plugin id and mcp name is rejected", async () => {
  const calls = [];
  const cfg = createClaudeConfig({ run: async (a) => { calls.push(a); return { code: 0, stdout: "{}", stderr: "" }; }, claudeJson: path.join(os.tmpdir(), "sec-bk-unused", "nope.json"), backupDir: path.join(os.tmpdir(), "sec-bk-unused") });
  await assert.rejects(cfg.pluginAction("--help@x", "enable"), { status: 400 });
  await assert.rejects(cfg.mcpAdd("--help", { command: "x" }), { status: 400 });
  await assert.rejects(cfg.mcpRemove("--help"), { status: 400 });
  assert.equal(calls.length, 0);
});

test("6. option-like text stays out of option position in engine argv", () => {
  // Every engine takes the prompt on stdin, so no user text is in argv; a resume id is validated.
  assert.ok(!buildCursorArgs({ model: "m", cwd: "/w", prompt: "--force" }).includes("--force"));
  assert.ok(!buildSpawnArgs({ model: "m", resume: "r1" }).includes("--force"));
  assert.throws(() => buildCodexArgs({ model: "m", cwd: "/w", resume: "--dangerously-bypass-approvals-and-sandbox" }), /bad resume id/);
  assert.ok(buildCodexArgs({ model: "m", cwd: "/w", resume: "019a-b.c" }).includes("019a-b.c"));
});

test("7. request body over 1 MB is 413", async () => {
  await withServer({}, async ({ port }) => {
    const r = await req(port, "POST", "/api/sessions", { headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "x".repeat(1_200_000) }) });
    assert.equal(r.status, 413);
  });
});

// 7b. Oversized WebSocket frames: covered by server/ws.test.mjs (1009 close).

test("8. CSP", () => {
  const csp = cspFor("<html><script>var a=1</script><script src=x.js></script></html>");
  assert.doesNotMatch(csp, /unsafe-eval/);
  const script = csp.split("; ").find((d) => d.startsWith("script-src"));
  assert.doesNotMatch(script, /unsafe-inline/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /base-uri 'none'/);
});

test("9. OPEN by design: a non-local token holder can add an MCP server", async () => {
  // A token holder can already start chats that run commands, so mcp add adds no new power.
  const added = [];
  const claudeConfig = { mcpAdd: async (name, config) => { added.push(name); return { servers: [] }; } };
  await withServer({ isLocal: () => false, claudeConfig }, async ({ port, access }) => {
    const r = await req(port, "POST", "/api/config/mcp", { headers: { "x-canopy-token": access, "content-type": "application/json" }, body: JSON.stringify({ name: "x", config: { command: "calc" } }) });
    assert.equal(r.status, 200);
    assert.deepEqual(added, ["x"]);
  });
});

test("the system folder window only opens for a caller on the Canopy PC", async () => {
  await withServer({ isLocal: () => false }, async ({ port, access }) => {
    const r = await req(port, "POST", "/api/fs/pick", { headers: { "x-canopy-token": access, origin: `http://127.0.0.1:${port}`, "content-type": "application/json" }, body: "{}" });
    assert.equal(r.status, 403);
    assert.match(r.text, /opens on the PC that runs Canopy/);
  });
});

test("file links open only for a caller on the Canopy PC, from this site", async () => {
  const opened = [];
  const openSpawn = (cmd, args) => {
    opened.push([cmd, args]);
    const child = new EventEmitter();
    child.unref = () => {};
    setImmediate(() => child.emit("spawn"));
    return child;
  };
  const body = JSON.stringify({ href: pathToFileURL(process.cwd()).href });
  await withServer({ isLocal: () => false, openSpawn }, async ({ port, access }) => {
    const r = await req(port, "POST", "/api/open-path", { headers: { "x-canopy-token": access, "content-type": "application/json" }, body });
    assert.equal(r.status, 403);
  });
  await withServer({ openSpawn }, async ({ port }) => {
    assert.equal((await req(port, "POST", "/api/open-path", { headers: { "content-type": "application/json", origin: "http://evil.example" }, body })).status, 403);
    assert.equal((await req(port, "POST", "/api/open-path", { headers: { "content-type": "application/json", "x-forwarded-for": "100.71.252.5" }, body })).status, 401);
    const ok = await req(port, "POST", "/api/open-path", { headers: { "content-type": "application/json", origin: `http://127.0.0.1:${port}` }, body });
    assert.equal(ok.status, 200, ok.text);
    assert.equal(JSON.parse(ok.text).opened, "folder");
  });
  assert.equal(opened.length, 1);
});

test("work graph reveal and snooze POSTs follow the open-path guard; reveal only accepts scanned notes", async () => {
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), "sec-vault-"));
  fs.writeFileSync(path.join(vault, "Note.md"), "---\nnode_kind: output\ntitle: Note\n---\nbody\n");
  const spawned = [];
  const openSpawn = (cmd, args) => {
    spawned.push([cmd, args]);
    const child = new EventEmitter();
    child.unref = () => {};
    setImmediate(() => child.emit("spawn"));
    return child;
  };
  const post = (port, url, extra, b) => req(port, "POST", url, { headers: { "content-type": "application/json", ...extra }, body: JSON.stringify(b) });
  try {
    for (const [url, b] of [["/api/workgraph/reveal", { path: "Note.md" }], ["/api/workgraph/snooze", { path: "Note.md", until: null }]]) {
      await withServer({ isLocal: () => false, openSpawn }, async ({ port, access }) => {
        const r = await post(port, url, { "x-canopy-token": access, origin: `http://127.0.0.1:${port}` }, b);
        assert.equal(r.status, url.endsWith("reveal") ? 403 : 200, `${url} non-local`);
      });
      await withServer({ openSpawn }, async ({ port, dir }) => {
        fs.writeFileSync(path.join(dir, "..", "vault.json"), JSON.stringify({ path: vault }));
        assert.equal((await post(port, url, { origin: "http://evil.example" }, b)).status, 403, `${url} evil origin`);
        assert.equal((await post(port, url, { "x-forwarded-for": "100.71.252.5" }, b)).status, 401, `${url} proxied`);
        const ok = await post(port, url, { origin: `http://127.0.0.1:${port}` }, b);
        assert.equal(ok.status, 200, ok.text);
        if (url.endsWith("reveal")) assert.deepEqual(JSON.parse(ok.text), { opened: "revealed" });
      });
    }
    assert.equal(spawned.length, 1);
    // Linux has no select-in-folder, so reveal opens the note's folder there.
    assert.ok(JSON.stringify(spawned[0]).includes(process.platform === "linux" ? path.basename(vault) : "Note.md"));
    if (process.platform === "darwin") assert.deepEqual(spawned[0], ["open", ["-R", path.join(vault, "Note.md")]]);

    await withServer({ openSpawn }, async ({ port, dir }) => {
      fs.writeFileSync(path.join(dir, "..", "vault.json"), JSON.stringify({ path: vault }));
      const local = { origin: `http://127.0.0.1:${port}` };
      for (const p of ["Nope.md", "../Note.md", "a/../Note.md", "/etc/hosts", ""]) assert.equal((await post(port, "/api/workgraph/reveal", local, { path: p })).status, 400, p);
      assert.equal((await post(port, "/api/workgraph/snooze", local, { path: "Nope.md", until: null })).status, 400);
    });
    assert.equal(spawned.length, 1, "a refused path never spawns");
  } finally { fs.rmSync(vault, { recursive: true, force: true }); }
});

test("another device gets its own HttpOnly device cookie, kept once set", async () => {
  await withServer({ isLocal: () => false }, async ({ port, access }) => {
    const headers = { "x-canopy-token": access, origin: `http://127.0.0.1:${port}`, "content-type": "application/json" };
    const first = await req(port, "POST", "/api/sessions", { headers, body: "{}" });
    const cookie = String(first.headers["set-cookie"]);
    assert.match(cookie, /^canopy_device=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Strict; Path=\//);
    const again = await req(port, "POST", "/api/sessions", { headers: { ...headers, cookie: cookie.split(";")[0] }, body: "{}" });
    assert.equal(again.headers["set-cookie"], undefined);
  });
});

test("an empty access-token or hook-header file is refilled and never matches an empty credential", () => {
  const secretsDir = fs.mkdtempSync(path.join(os.tmpdir(), "sec-empty-"));
  try {
    fs.writeFileSync(path.join(secretsDir, "access-token"), "");
    fs.writeFileSync(path.join(secretsDir, "hook-header"), "");
    const auth = createAuth(secretsDir);
    assert.equal(auth.isAccess(""), false);
    assert.equal(auth.hasAccess({ headers: { "x-canopy-token": "", cookie: "canopy_access=" } }), false);
    assert.equal(auth.hasHook({ headers: { "x-canopy-hook-token": "" } }), false);
    assert.notEqual(auth.accessToken(), "");
    assert.notEqual(fs.readFileSync(path.join(secretsDir, "hook-header"), "utf8").trim(), "");
  } finally { fs.rmSync(secretsDir, { recursive: true, force: true }); }
});

test("/api/trail treats prototype keys as unknown sessions", async () => {
  await withServer({}, async ({ port }) => {
    for (const key of ["constructor", "__proto__"]) {
      const r = await req(port, "GET", `/api/trail?key=${key}`);
      assert.equal(r.status, 404, key);
      assert.equal(JSON.parse(r.text).error, "unknown session");
    }
  });
});

test("/api/search with a negative limit still returns the matching chats", async () => {
  await withServer({}, async ({ port }) => {
    for (const id of ["s1", "s2"]) {
      const body = JSON.stringify({ session_id: id, cwd: "C:/x/proj", prompt: "zebrafinch needle" });
      await req(port, "POST", "/hooks/UserPromptSubmit", { headers: { "content-type": "application/json", "x-agent-host": "MAIN-PC" }, body });
    }
    const r = JSON.parse((await req(port, "GET", "/api/search?q=zebrafinch&limit=-1")).text);
    assert.equal(r.chats.length, 2);
  });
});

test("hook intake rejects hostile ids with 400 and does not store them", async () => {
  await withServer({}, async ({ port, dir }) => {
    const send = (b) => req(port, "POST", "/hooks/SubagentStart", { headers: { "content-type": "application/json", "x-agent-host": "MAIN-PC" }, body: JSON.stringify(b) });
    for (const b of [{ session_id: "s", agent_id: "__proto__" }, { session_id: "constructor" }, { session_id: "s", agent_id: "prototype" }, { session_id: ["a"] }]) {
      assert.equal((await send(b)).status, 400, JSON.stringify(b));
    }
    assert.equal((await send({ session_id: "s", agent_id: "a1" })).status, 200);
    assert.equal(({}).tool_count, undefined);
    assert.equal(fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("").includes("__proto__"), false);
  });
});

test("restart over a day file with hostile ids starts cleanly", async () => {
  await withServer({}, async ({ dir }) => {
    const ts = new Date().toISOString();
    const lines = [{ session_id: "s", event: "SessionStart" }, { session_id: "s", agent_id: "__proto__", event: "SubagentStart" }, { session_id: "__proto__", event: "SessionStart" }]
      .map((e) => JSON.stringify({ ...e, ts, host: "MAIN-PC" })).join("\n") + "\n";
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "sec-replay-"));
    const dir2 = path.join(root, "events");
    fs.mkdirSync(dir2);
    fs.writeFileSync(path.join(dir2, `${ts.slice(0, 10)}.jsonl`), lines);
    const server = createServer({ dataDir: dir2, secretsDir: path.join(root, "secrets") });
    const port = await listen(server);
    try {
      const r = await req(port, "GET", "/api/sessions");
      assert.equal(r.status, 200);
      assert.equal(({}).agent_id, undefined);
    } finally { await close(server); fs.rmSync(root, { recursive: true, force: true }); }
  });
});

test("/api/fs/dirs refuses UNC paths and same-site browser requests", async () => {
  await withServer({}, async ({ port }) => {
    const unc = await req(port, "GET", `/api/fs/dirs?path=${encodeURIComponent("\\\\10.255.255.1\\x")}`);
    assert.equal(unc.status, 400);
    for (const site of ["same-site", "cross-site"]) {
      assert.equal((await req(port, "GET", "/api/fs/dirs", { headers: { "sec-fetch-site": site } })).status, 403, site);
    }
    assert.equal((await req(port, "GET", "/api/fs/dirs", { headers: { "sec-fetch-site": "same-origin" } })).status, 200);
  });
});

test("/api/stream returns 503 once the client cap is reached", async () => {
  await withServer({ maxStreamClients: 1 }, async ({ port }) => {
    const ac = new AbortController();
    try {
      const a = await fetch(`http://127.0.0.1:${port}/api/stream`, { signal: ac.signal });
      assert.equal(a.status, 200);
      const b = await fetch(`http://127.0.0.1:${port}/api/stream`, { signal: ac.signal });
      assert.equal(b.status, 503);
    } finally { ac.abort(); }
  });
});
