// OAuth 2.0 authorization code + PKCE for connectors (contract in docs/integrations.md).
// Tokens live in the keychain slot under "oauth"; they never appear in errors, logs or detail.
import http from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { fail } from "../http.mjs";
import { SIGN_IN_MS } from "./cli.mjs";

const SKEW = 60_000;
const b64 = (buf) => buf.toString("base64url");
const of = (v, config) => (typeof v === "function" ? v(config) : v);

export function oauthClient({ id, name = id, authorizeUrl, tokenUrl, scopes = [], authParams }) {
  const queue = new Map(); // One chain per slot: read, expiry check and refresh run in order.
  const pending = new Map(); // The read or refresh in flight per slot.
  const again = () => fail(401, `Sign in to ${name} again in Settings > Connections.`);

  const read = async (ctx) => { try { return JSON.parse(await ctx.secrets.get("oauth")); } catch { return null; } };

  // ctx.fetch and ctx.signInMs exist for tests.
  async function token(ctx, params) {
    // Google requires the Desktop client's secret, which Google does not treat as confidential.
    const body = new URLSearchParams({ ...params, client_id: ctx.config.clientId });
    if (ctx.config.clientSecret) body.set("client_secret", ctx.config.clientSecret);
    const r = await (ctx.fetch ?? globalThis.fetch)(of(tokenUrl, ctx.config), {
      method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" }, body, signal: AbortSignal.timeout(20_000),
    }).catch(() => Promise.reject(fail(502, `Could not reach ${name}.`)));
    const out = await r.json().catch(() => ({}));
    return { ok: r.ok && typeof out.access_token === "string", status: r.status, out };
  }

  // A reply without a new refresh token keeps the previous one.
  const save = (ctx, out, prev) => {
    const t = { ...prev, ...out };
    return ctx.secrets.set("oauth", JSON.stringify({
      ...Object.fromEntries(["access_token", "refresh_token"].map((k) => [k, t[k] ?? ""])),
      // A reply without expires_in is a token that does not expire.
      expires_at: Number(out.expires_in) > 0 ? Date.now() + Number(out.expires_in) * 1000 : null,
    }));
  };

  async function refresh(ctx, t) {
    if (!t.refresh_token) { await ctx.secrets.remove("oauth"); throw again(); }
    const { ok, status, out } = await token(ctx, { grant_type: "refresh_token", refresh_token: t.refresh_token });
    if (!ok) {
      if ((status === 400 || status === 401) && out.error !== "invalid_client") { await ctx.secrets.remove("oauth"); throw again(); }
      throw fail(502, `${name} did not refresh the sign-in (HTTP ${status}).`);
    }
    await save(ctx, out, t);
    return out.access_token;
  }

  // Calls during a read or refresh share it, so one failed refresh fails them all once.
  function accessToken(ctx) {
    const slot = ctx.slot ?? "";
    if (pending.has(slot)) return pending.get(slot);
    const run = (queue.get(slot) ?? Promise.resolve()).then(async () => {
      try {
        const t = await read(ctx);
        if (!t?.access_token) throw fail(401, `Sign in to ${name} in Settings > Connections.`);
        if (t.expires_at == null || t.expires_at - SKEW > Date.now()) return t.access_token;
        return await refresh(ctx, t);
      } finally { pending.delete(slot); }
    });
    pending.set(slot, run);
    queue.set(slot, run.catch(() => {}));
    return run;
  }

  async function signIn(ctx) {
    const { clientId, redirectPort } = ctx.config;
    if (!clientId || !Number.isInteger(redirectPort)) throw fail(400, `${name} is not set up. Ask your admin for the Canopy integration settings.`);
    const verifier = b64(randomBytes(32)), state = b64(randomBytes(16));
    let finish;
    const done = new Promise((resolve, reject) => { finish = { resolve, reject }; });
    const server = http.createServer((req, res) => {
      const u = new URL(req.url, "http://127.0.0.1");
      if (u.pathname !== "/callback") { res.writeHead(404).end(); return; }
      const bad = u.searchParams.get("state") !== state ? "The sign-in response did not match this request." : u.searchParams.get("error") || !u.searchParams.get("code") ? `${name} did not approve the sign-in.` : null;
      res.writeHead(bad ? 400 : 200, { "content-type": "text/plain; charset=utf-8" }).end(bad ?? "Signed in. You can close this tab.");
      bad ? finish.reject(fail(400, bad)) : finish.resolve(u.searchParams.get("code"));
    });
    let timer;
    try {
      await new Promise((resolve, reject) => { server.once("error", reject); server.listen(redirectPort, "127.0.0.1", resolve); })
        .catch(() => Promise.reject(fail(500, "Could not listen for the sign-in. Is another sign-in running?")));
      const redirect = `http://127.0.0.1:${server.address().port}/callback`;
      const url = new URL(of(authorizeUrl, ctx.config));
      const q = { response_type: "code", client_id: clientId, redirect_uri: redirect, scope: of(scopes, ctx.config).join(" "), state, code_challenge: b64(createHash("sha256").update(verifier).digest()), code_challenge_method: "S256", ...of(authParams, ctx.config) };
      for (const [k, v] of Object.entries(q)) url.searchParams.set(k, v);
      ctx.progress?.({ url: url.href });
      ctx.openUrl(url.href);
      timer = setTimeout(() => finish.reject(fail(408, "Sign-in timed out. Please try again.")), ctx.signInMs ?? SIGN_IN_MS);
      const code = await done;
      const { ok, out } = await token(ctx, { grant_type: "authorization_code", code, redirect_uri: redirect, code_verifier: verifier });
      if (!ok) throw fail(502, `${name} did not accept the sign-in.`);
      await save(ctx, out);
    } finally {
      clearTimeout(timer);
      server.close();
      server.closeAllConnections();
    }
  }

  return {
    signIn, accessToken,
    signOut: (ctx) => {
      const slot = ctx.slot ?? "";
      const run = (queue.get(slot) ?? Promise.resolve()).then(() => ctx.secrets.remove("oauth"));
      queue.set(slot, run.catch(() => {}));
      return run;
    },
    signedIn: async (ctx) => !!(await read(ctx))?.access_token,
  };
}
