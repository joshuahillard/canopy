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
  assert.ok(calls.includes("https://api.github.com/repos/joshuahillard/canopy-releases/releases/tags/v1.4.0"));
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

const statusOf = async (su) => JSON.parse((await run(su, "/api/shell-update/status")).body);
const fixed = (status, body = "") => async () => new Response(body, { status });

test("status: ok, no-release, needs-sign-in and error", async () => {
  const st = async (fetchImpl, tok) => statusOf(createShellUpdate({ fetchImpl, getToken: async () => tok }));
  assert.deepEqual(await st(stub([]), "t"), { state: "ok", connector: "github" });
  assert.equal((await st(stub([], { assets: [] }), "t")).state, "no-release");
  assert.equal((await st(fixed(404), "t")).state, "no-release");
  assert.equal((await st(fixed(404), "")).state, "needs-sign-in");
  assert.equal((await st(fixed(401), "")).state, "needs-sign-in");
  const publicNoRelease = async (url) => new Response("", { status: url.endsWith("/releases/latest") ? 404 : 200 });
  assert.equal((await st(publicNoRelease, "")).state, "no-release");
  assert.equal((await st(fixed(500), "t")).state, "error");
  assert.equal((await st(async () => { throw new Error("net"); }, "t")).state, "error");
});

test("token comes from gh auth token on the injected ctx", async () => {
  const saved = [process.env.GH_TOKEN, process.env.GITHUB_TOKEN];
  delete process.env.GH_TOKEN; delete process.env.GITHUB_TOKEN;
  try {
    const calls = [];
    const ctx = {
      platform: { win: false, whichCommand: (b) => ["which", [b]] },
      run: async (file, args) => (file === "which" ? { code: 0, stdout: "/x/gh", stderr: "" } : args.join(" ") === "auth token" ? { code: 0, stdout: "ghtok", stderr: "" } : { code: 1, stdout: "", stderr: "" }),
      exists: () => true,
    };
    assert.equal((await statusOf(createShellUpdate({ fetchImpl: stub(calls), ctx }))).state, "ok");
    assert.equal(calls[0][1].Authorization, "Bearer ghtok");
  } finally { [process.env.GH_TOKEN, process.env.GITHUB_TOKEN] = saved.map((v) => v ?? undefined); for (const k of ["GH_TOKEN", "GITHUB_TOKEN"]) if (process.env[k] === undefined) delete process.env[k]; }
});

test("status clears the missed-token wait so a fresh sign-in is seen at once", async () => {
  const tokens = ["", "tok"];
  const calls = [];
  const su = createShellUpdate({ fetchImpl: stub(calls), getToken: async () => tokens.shift() ?? "tok" });
  assert.equal((await statusOf(su)).state, "ok");
  assert.ok(!("Authorization" in calls.at(-1)[1]));
  await statusOf(su);
  assert.equal(calls.at(-1)[1].Authorization, "Bearer tok");
});

const hungFetch = (seen) => (url, opts) => new Promise((_, reject) => { seen.push(opts); opts.signal.addEventListener("abort", () => reject(new Error("aborted"))); });

test("a hung GitHub request times out with 502", async () => {
  const seen = [];
  const res = await run(createShellUpdate({ fetchImpl: hungFetch(seen), getToken: async () => "t", fetchTimeoutMs: 20 }), "/api/shell-update/latest.json");
  assert.equal(res.code, 502);
  assert.ok(seen[0].signal);
});

test("closing the client response aborts the upstream download", async () => {
  let upstream;
  const fetchImpl = async (url, opts) => {
    if (url.endsWith("/releases/latest")) return new Response(JSON.stringify(release));
    upstream = opts.signal;
    return new Response(new ReadableStream({ start() {} }));
  };
  const closers = [];
  const res = mkRes();
  res.on = (ev, fn) => { if (ev === "close") closers.push(fn); return res; };
  res.write = () => true;
  createShellUpdate({ fetchImpl, getToken: async () => "t" }).handle({ headers: { host: "h" } }, res, "/api/shell-update/asset/Canopy_1.0_x64-setup.exe");
  while (!res.code) await new Promise((r) => setTimeout(r, 5));
  assert.equal(upstream.aborted, false);
  closers.forEach((f) => f());
  assert.equal(upstream.aborted, true);
});

test("release notes since a version: every newer release up to the target, newest first; drafts and later versions left out", async () => {
  const rels = [
    { tag_name: "v0.2.8", body: "later" },
    { tag_name: "v0.2.7", name: "Canopy v0.2.7", published_at: "2026-11-03T18:00:00Z", body: "seven" },
    { tag_name: "v0.2.6", body: "six" },
    { tag_name: "v0.2.5", draft: true, body: "draft" },
    { tag_name: "v0.2.4", body: "four" },
    { tag_name: "v0.2.3", body: "three" },
  ];
  const fetchImpl = async (url) => (url.includes("/releases?per_page=") ? new Response(JSON.stringify(rels)) : new Response("", { status: 404 }));
  const su = createShellUpdate({ fetchImpl, getToken: async () => "t" });
  const a = await run(su, "/api/shell-update/notes/0.2.7/since/0.2.3");
  assert.equal(a.code, 200);
  assert.deepEqual(JSON.parse(a.body), { version: "0.2.7", date: "2026-11-03", name: "Canopy v0.2.7", markdown: "## Canopy 0.2.7\n\nseven\n\n## Canopy 0.2.6\n\nsix\n\n## Canopy 0.2.4\n\nfour" });
  assert.equal(JSON.parse((await run(su, "/api/shell-update/notes/0.2.7/since/0.2.6")).body).markdown, "seven");
  assert.equal((await run(su, "/api/shell-update/notes/0.2.7/since/x")).code, 400);
});

test("a rejected token is read again once, so a new gh sign-in works without a restart", async () => {
  const tokens = ["old", "new"];
  const seen = [];
  const fetchImpl = async (url, opts) => {
    seen.push(opts.headers.Authorization);
    return opts.headers.Authorization === "Bearer old" ? new Response("", { status: 401 }) : stub([])(url, opts);
  };
  const su = createShellUpdate({ fetchImpl, getToken: async () => tokens.shift() ?? "new" });
  assert.equal((await statusOf(su)).state, "ok");
  assert.deepEqual(seen.slice(0, 2), ["Bearer old", "Bearer new"]);
});

test("repeated update checks reuse the release answer instead of asking GitHub each time", async () => {
  const calls = [];
  const su = createShellUpdate({ fetchImpl: stub(calls), getToken: async () => "t" });
  for (let i = 0; i < 3; i++) await run(su, "/api/shell-update/latest.json");
  await statusOf(su);
  assert.equal(calls.filter(([u]) => u.endsWith("/releases/latest")).length, 1);
  assert.equal(calls.filter(([u]) => u.endsWith("/a/1")).length, 1);
});

test("release notes since a prerelease include the final release of the same version", async () => {
  const rels = [{ tag_name: "v0.4.0", body: "final" }, { tag_name: "v0.4.0-rc.1", body: "rc" }];
  const fetchImpl = async (url) => (url.includes("/releases?per_page=") ? new Response(JSON.stringify(rels)) : new Response("", { status: 404 }));
  const res = await run(createShellUpdate({ fetchImpl, getToken: async () => "t" }), "/api/shell-update/notes/0.4.0/since/0.4.0-rc.1");
  assert.equal(res.code, 200);
  assert.equal(JSON.parse(res.body).markdown, "final");
});
