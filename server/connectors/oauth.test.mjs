import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { oauthClient } from "./oauth.mjs";

const client = oauthClient({ id: "zen", name: "Zen", authorizeUrl: (c) => `https://${c.subdomain}.example/authorize`, tokenUrl: "http://token.test/token", scopes: ["read"], authParams: { prompt: "login" } });

function rig({ tokenReply } = {}) {
  const store = new Map();
  const posts = [];
  const opened = [];
  const ctx = {
    config: { clientId: "cid", redirectPort: 0, subdomain: "acme" }, slot: "zen", signInMs: 400,
    secrets: { get: async (k) => store.get(k) ?? null, set: async (k, v) => void store.set(k, v), remove: async (k) => store.delete(k) },
    progress: (p) => opened.push(p),
    openUrl: (u) => opened.push(u),
    fetch: async (url, init) => {
      const form = Object.fromEntries(init.body);
      posts.push(form);
      const r = tokenReply(form, posts.length);
      return { ok: r.status === 200, status: r.status, json: async () => r.body };
    },
  };
  return { ctx, store, posts, opened };
}
const get = (url) => new Promise((resolve, reject) => http.get(url, (res) => { res.resume(); res.on("end", () => resolve(res.statusCode)); }).on("error", reject));
// The browser step: read the authorize URL ctx.openUrl was given, then hit the redirect with the code.
async function browse(opened, mutate = (u) => u) {
  while (!opened.some((o) => typeof o === "string")) await new Promise((r) => setTimeout(r, 5));
  const url = new URL(opened.find((o) => typeof o === "string"));
  const back = new URL(url.searchParams.get("redirect_uri"));
  back.searchParams.set("code", "the-code");
  back.searchParams.set("state", url.searchParams.get("state"));
  return { url, status: await get(mutate(back).href) };
}
const save = (store, over) => store.set("oauth", JSON.stringify({ access_token: "a1", refresh_token: "r1", expires_at: Date.now() + 3600_000, ...over }));

test("sign-in round trip: PKCE, state, tokens saved, listener closed", async () => {
  const { ctx, store, posts, opened } = rig({ tokenReply: () => ({ status: 200, body: { access_token: "a1", refresh_token: "r1", expires_in: 3600 } }) });
  const done = client.signIn(ctx);
  const { url, status } = await browse(opened);
  await done;
  assert.equal(status, 200);
  assert.equal(url.origin + url.pathname, "https://acme.example/authorize");
  assert.deepEqual([url.searchParams.get("client_id"), url.searchParams.get("scope"), url.searchParams.get("code_challenge_method"), url.searchParams.get("prompt")], ["cid", "read", "S256", "login"]);
  assert.deepEqual(opened.find((o) => o.url), { url: url.href });
  assert.equal(posts[0].grant_type, "authorization_code");
  assert.equal(posts[0].code, "the-code");
  assert.equal(url.searchParams.get("code_challenge"), (await import("node:crypto")).createHash("sha256").update(posts[0].code_verifier).digest("base64url"));
  assert.equal(JSON.parse(store.get("oauth")).refresh_token, "r1");
  assert.equal(await client.signedIn(ctx), true);
  await assert.rejects(get(new URL(url.searchParams.get("redirect_uri")).href), /ECONNREFUSED|ECONNRESET|socket hang up/);
  await client.signOut(ctx);
  assert.equal(await client.signedIn(ctx), false);
});

test("a configured client secret goes with every token request, and only then", async () => {
  const { ctx, posts, store } = rig({ tokenReply: () => ({ status: 200, body: { access_token: "a2", expires_in: 3600 } }) });
  save(store, { expires_at: Date.now() });
  await client.accessToken(ctx);
  ctx.config.clientSecret = "sec";
  save(store, { expires_at: Date.now() });
  await client.accessToken(ctx);
  assert.deepEqual(posts.map((p) => p.client_secret), [undefined, "sec"]);
});

test("a state mismatch is rejected and nothing is saved", async () => {
  const { ctx, store, posts, opened } = rig({ tokenReply: () => ({ status: 200, body: {} }) });
  const done = client.signIn(ctx);
  const [{ status }] = await Promise.all([browse(opened, (u) => (u.searchParams.set("state", "wrong"), u)), assert.rejects(done, (e) => e.status === 400)]);
  assert.equal(status, 400);
  assert.equal(posts.length, 0);
  assert.equal(store.size, 0);
});

test("sign-in times out and closes the listener", async () => {
  const { ctx, opened } = rig({ tokenReply: () => ({ status: 200, body: {} }) });
  ctx.signInMs = 60;
  const done = client.signIn(ctx);
  const redirect = await (async () => { while (!opened.some((o) => typeof o === "string")) await new Promise((r) => setTimeout(r, 5)); return new URL(opened.find((o) => typeof o === "string")).searchParams.get("redirect_uri"); })();
  await assert.rejects(done, (e) => e.status === 408);
  await assert.rejects(get(redirect), /ECONNREFUSED|ECONNRESET|socket hang up/);
});

test("an unconfigured connector asks for admin settings", async () => {
  const { ctx } = rig();
  ctx.config = {};
  await assert.rejects(client.signIn(ctx), /Ask your admin/);
});

test("accessToken: fresh token as is, refresh before expiry, rotated refresh token saved", async () => {
  const { ctx, store, posts } = rig({ tokenReply: () => ({ status: 200, body: { access_token: "a2", refresh_token: "r2", expires_in: 3600 } }) });
  await assert.rejects(client.accessToken(ctx), (e) => e.status === 401);
  save(store, {});
  assert.equal(await client.accessToken(ctx), "a1");
  assert.equal(posts.length, 0);
  save(store, { expires_at: Date.now() + 30_000 });
  assert.equal(await client.accessToken(ctx), "a2");
  assert.deepEqual([posts[0].grant_type, posts[0].refresh_token], ["refresh_token", "r1"]);
  assert.equal(JSON.parse(store.get("oauth")).refresh_token, "r2");
});

test("a rejected refresh clears the tokens and fails with 401; a server error or rate limit keeps them", async () => {
  const { ctx, store } = rig({ tokenReply: (_f, n) => ({ status: n === 1 ? 503 : n === 2 ? 429 : 400, body: { error: "invalid_grant" } }) });
  save(store, { expires_at: 1 });
  await assert.rejects(client.accessToken(ctx), (e) => e.status === 502);
  assert.ok(store.has("oauth"));
  await assert.rejects(client.accessToken(ctx), (e) => e.status === 502);
  assert.ok(store.has("oauth"));
  await assert.rejects(client.accessToken(ctx), (e) => e.status === 401 && /Sign in to Zen again/.test(e.message));
  assert.equal(store.has("oauth"), false);
});

test("concurrent accessToken calls share one refresh", async () => {
  const { ctx, store, posts } = rig({ tokenReply: () => ({ status: 200, body: { access_token: "a2", expires_in: 3600 } }) });
  save(store, { expires_at: 1 });
  const all = await Promise.all([client.accessToken(ctx), client.accessToken(ctx), client.accessToken(ctx)]);
  assert.deepEqual(all, ["a2", "a2", "a2"]);
  assert.equal(posts.length, 1);
  assert.equal(JSON.parse(store.get("oauth")).refresh_token, "r1");
});

test("concurrent calls share one failed refresh", async () => {
  const { ctx, store, posts } = rig({ tokenReply: () => ({ status: 503, body: {} }) });
  save(store, { expires_at: 1 });
  const all = await Promise.allSettled([client.accessToken(ctx), client.accessToken(ctx), client.accessToken(ctx)]);
  assert.deepEqual(all.map((r) => r.reason?.status), [502, 502, 502]);
  assert.equal(posts.length, 1);
});

test("a call after sign-out reads after the removal", async () => {
  const { ctx, store } = rig({ tokenReply: () => ({ status: 200, body: { access_token: "a2", expires_in: 3600 } }) });
  save(store, { expires_at: 1 });
  const out = client.signOut(ctx);
  await assert.rejects(client.accessToken(ctx), (e) => e.status === 401);
  await out;
  assert.equal(store.has("oauth"), false);
});

test("a token without expires_in never refreshes", async () => {
  const { ctx, store, posts } = rig({ tokenReply: () => ({ status: 200, body: { access_token: "a2" } }) });
  save(store, { expires_at: null });
  assert.equal(await client.accessToken(ctx), "a1");
  assert.equal(posts.length, 0);
});

test("an invalid_client reply keeps the stored tokens", async () => {
  const { ctx, store } = rig({ tokenReply: () => ({ status: 401, body: { error: "invalid_client" } }) });
  save(store, { expires_at: 1 });
  await assert.rejects(client.accessToken(ctx), (e) => e.status === 502);
  assert.ok(store.has("oauth"));
});

test("a read that resolves after a concurrent refresh finished does not refresh again", async () => {
  const { ctx, store, posts } = rig({ tokenReply: () => ({ status: 200, body: { access_token: "a2", refresh_token: "r2", expires_in: 3600 } }) });
  save(store, { expires_at: 1 });
  let reads = 0, release;
  const gate = new Promise((res) => { release = res; });
  const get = ctx.secrets.get;
  ctx.secrets.get = async (k) => (++reads === 2 ? get(k).then(async (v) => (await gate, v)) : get(k));
  const first = client.accessToken(ctx);
  const second = client.accessToken(ctx);
  assert.equal(await first, "a2");
  release();
  assert.equal(await second, "a2");
  assert.equal(posts.length, 1);
  assert.ok(store.has("oauth"));
});
