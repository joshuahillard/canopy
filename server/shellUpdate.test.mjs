import test from "node:test";
import assert from "node:assert/strict";
import { createShellUpdate } from "./shellUpdate.mjs";

const mkRes = () => { const r = { code: 0, body: "", headers: {}, writeHead(c, h) { r.code = c; r.headers = h ?? {}; }, end(b) { r.body += b ?? ""; r.done = true; }, write(b) { r.body += b; }, on() { return r; }, once() { return r; }, emit() {} }; return r; };
const wait = (r) => new Promise((ok) => { const t = setInterval(() => { if (r.done) { clearInterval(t); ok(); } }, 5); });
const release = { assets: [{ name: "latest.json", url: "https://api.github.com/a/1" }, { name: "Canopy_1.0_x64-setup.exe", url: "https://api.github.com/a/2" }] };
const latestJson = { version: "1.0", platforms: { "windows-x86_64": { signature: "s", url: "https://github.com/o/r/releases/download/v1/Canopy_1.0_x64-setup.exe" } } };
const stub = (calls, rel = release) => async (url, opts) => {
  calls.push([url, opts.headers]);
  if (url.endsWith("/releases/latest")) return rel ? new Response(JSON.stringify(rel)) : new Response("", { status: 404 });
  if (url.endsWith("/a/1")) return new Response(JSON.stringify(latestJson));
  return new Response("BINARY");
};
const run = async (su, path) => { const res = mkRes(); su.handle({ headers: { host: "h:8790" } }, res, path); await wait(res); return res; };

test("latest.json rewrites platform urls to the proxy", async () => {
  const calls = [];
  const res = await run(createShellUpdate({ fetchImpl: stub(calls), getToken: async () => "tok" }), "/api/shell-update/latest.json");
  assert.equal(res.code, 200);
  assert.equal(JSON.parse(res.body).platforms["windows-x86_64"].url, "http://h:8790/api/shell-update/asset/Canopy_1.0_x64-setup.exe");
  assert.equal(calls[0][1].Authorization, "Bearer tok");
  assert.ok(calls.every(([u]) => u.startsWith("https://api.github.com/")));
});

test("204 with no release or no latest.json asset", async () => {
  assert.equal((await run(createShellUpdate({ fetchImpl: stub([], null), getToken: async () => "t" }), "/api/shell-update/latest.json")).code, 204);
  assert.equal((await run(createShellUpdate({ fetchImpl: stub([], { assets: [] }), getToken: async () => "t" }), "/api/shell-update/latest.json")).code, 204);
});

test("asset streams known names and 404s unknown", async () => {
  const su = createShellUpdate({ fetchImpl: stub([]), getToken: async () => "t" });
  const ok = await run(su, "/api/shell-update/asset/Canopy_1.0_x64-setup.exe");
  assert.equal(ok.code, 200);
  assert.equal(ok.headers["content-type"], "application/octet-stream");
  assert.equal((await run(su, "/api/shell-update/asset/nope.exe")).code, 404);
});

test("no token falls back to anonymous public requests", async () => {
  const calls = [];
  const res = await run(createShellUpdate({ fetchImpl: stub(calls), getToken: async () => "" }), "/api/shell-update/latest.json");
  assert.equal(res.code, 200);
  assert.ok(calls.length && calls.every(([, h]) => !("Authorization" in h)));
});

test("a stranger with no token and a private repo gets no update, not an error", async () => {
  const denied = async () => new Response("", { status: 401 });
  const su = createShellUpdate({ fetchImpl: denied, getToken: async () => "" });
  assert.equal((await run(su, "/api/shell-update/latest.json")).code, 204);
  assert.equal((await run(su, "/api/shell-update/asset/x.exe")).code, 404);
});

test("CANOPY_UPDATE_PUBLIC=1 skips the token even when one exists", async () => {
  process.env.CANOPY_UPDATE_PUBLIC = "1";
  try {
    const calls = [];
    await run(createShellUpdate({ fetchImpl: stub(calls), getToken: async () => "tok" }), "/api/shell-update/latest.json");
    assert.ok(calls.every(([, h]) => !("Authorization" in h)));
  } finally { delete process.env.CANOPY_UPDATE_PUBLIC; }
});

test("release notes: tag lookup, fallback tag, 404, 400, token stays out of the body", async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push(url);
    if (url.endsWith("/tags/v1.2.3")) return new Response(JSON.stringify({ name: "Canopy 1.2.3", published_at: "2026-11-02T10:00:00Z", body: "- fix" }));
    if (url.endsWith("/tags/1.4.0")) return new Response(JSON.stringify({ name: null, published_at: null, body: null }));
    return new Response("", { status: 404 });
  };
  const su = createShellUpdate({ fetchImpl, getToken: async () => "secret-tok" });
  const a = await run(su, "/api/shell-update/notes/1.2.3");
  assert.equal(a.code, 200);
  assert.deepEqual(JSON.parse(a.body), { version: "1.2.3", date: "2026-11-02", name: "Canopy 1.2.3", markdown: "- fix" });
  assert.ok(!a.body.includes("secret-tok") && calls.every((u) => !u.includes("secret-tok")));
  const b = await run(su, "/api/shell-update/notes/1.4.0");
  assert.deepEqual(JSON.parse(b.body), { version: "1.4.0", date: null, name: "1.4.0", markdown: "" });
  assert.ok(calls.includes("https://api.github.com/repos/joshuahillard/agent-watch/releases/tags/v1.4.0"));
  assert.equal((await run(su, "/api/shell-update/notes/9.9.9")).code, 404);
  assert.equal((await run(su, "/api/shell-update/notes/abc")).code, 400);
});

test("a missing token is looked up again after a minute, so signing in to gh later works without a restart", async () => {
  const realNow = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  try {
    let tokens = ["", "tok"];
    const calls = [];
    const su = createShellUpdate({ fetchImpl: stub(calls), getToken: async () => tokens.shift() ?? "tok" });
    await run(su, "/api/shell-update/latest.json");
    assert.ok(!("Authorization" in calls.at(-1)[1]));
    now += 30_000;
    await run(su, "/api/shell-update/latest.json");
    assert.ok(!("Authorization" in calls.at(-1)[1]), "no second lookup inside the minute");
    now += 31_000;
    await run(su, "/api/shell-update/latest.json");
    assert.equal(calls.at(-1)[1].Authorization, "Bearer tok");
  } finally { Date.now = realNow; }
});
