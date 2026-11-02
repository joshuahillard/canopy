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

test("no token gives 503", async () => {
  assert.equal((await run(createShellUpdate({ fetchImpl: stub([]), getToken: async () => "" }), "/api/shell-update/latest.json")).code, 503);
});
