import test from "node:test";
import assert from "node:assert/strict";
import { createHmac, generateKeyPairSync, sign, constants } from "node:crypto";
import { createOidc, challengeFor, newVerifier } from "./oidc.mjs";

const ISS = "https://idp.test";
const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");

function provider({ authMethods } = {}) {
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const ec = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const state = { clock: 1_800_000_000_000, keys: [], fetches: { jwks: 0 }, tokenRequests: [] };
  const pub = (kp, kid) => ({ ...kp.publicKey.export({ format: "jwk" }), kid, use: "sig" });
  state.keys = [pub(rsa, "rsa1"), pub(ec, "ec1")];
  const claims = (o = {}) => {
    const t = Math.floor(state.clock / 1000);
    return { iss: ISS, aud: "canopy", sub: "u1", email: "u1@x.test", name: "U One", groups: ["g1"], nonce: "n1", iat: t, exp: t + 300, ...o };
  };
  const token = (c, alg = "RS256", kid = "rsa1", key = rsa.privateKey) => {
    const head = b64({ alg, kid, typ: "JWT" });
    const body = b64(c);
    const data = Buffer.from(`${head}.${body}`);
    let sig;
    if (alg === "RS256") sig = sign("sha256", data, key);
    else if (alg === "PS256") sig = sign("sha256", data, { key, padding: constants.RSA_PKCS1_PSS_PADDING, saltLength: 32 });
    else if (alg === "ES256") sig = sign("sha256", data, { key, dsaEncoding: "ieee-p1363" });
    else if (alg === "none") sig = Buffer.alloc(0);
    else sig = createHmac("sha256", rsa.publicKey.export({ type: "spki", format: "pem" })).update(data).digest();
    return `${head}.${body}.${sig.toString("base64url")}`;
  };
  const fetch = async (url, init) => {
    const ok = (body) => ({ ok: true, status: 200, json: async () => body });
    if (url.endsWith("/.well-known/openid-configuration")) {
      return ok({
        issuer: ISS, authorization_endpoint: `${ISS}/auth`, token_endpoint: `${ISS}/token`, jwks_uri: `${ISS}/jwks`,
        ...(authMethods ? { token_endpoint_auth_methods_supported: authMethods } : {}),
      });
    }
    if (url.endsWith("/jwks")) { state.fetches.jwks++; return ok({ keys: state.keys }); }
    if (url.endsWith("/token")) { state.tokenRequests.push(init); return ok({ id_token: "tok" }); }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const oidc = createOidc({
    issuer: ISS, clientId: "canopy", clientSecret: "sec", scopes: ["openid", "groups"], groupsClaim: "groups",
    redirectUri: "https://app.test/auth/callback", fetch, now: () => state.clock,
  });
  return { oidc, state, token, claims, rsa, ec, pub };
}

test("good RS256, PS256 and ES256 tokens verify and return identity", async () => {
  const p = provider();
  for (const [alg, kid, key] of [["RS256", "rsa1", p.rsa.privateKey], ["PS256", "rsa1", p.rsa.privateKey], ["ES256", "ec1", p.ec.privateKey]]) {
    const id = await p.oidc.verifyIdToken(p.token(p.claims(), alg, kid, key), "n1");
    assert.deepEqual(id, { sub: "u1", email: "u1@x.test", name: "U One", groups: ["g1"] });
  }
});

test("custom groups claim name is read", async () => {
  const p = provider();
  const oidc = createOidc({
    issuer: ISS, clientId: "canopy", clientSecret: "s", scopes: [], groupsClaim: "roles", redirectUri: "x",
    fetch: async (u) => {
      if (u.endsWith("openid-configuration")) return { ok: true, json: async () => ({ issuer: ISS, jwks_uri: `${ISS}/jwks` }) };
      return { ok: true, json: async () => ({ keys: p.state.keys }) };
    },
    now: () => p.state.clock,
  });
  const id = await oidc.verifyIdToken(p.token(p.claims({ roles: ["r1"] })), "n1");
  assert.deepEqual(id.groups, ["r1"]);
});

test("bad claims are rejected", async () => {
  const p = provider();
  const bad = (claims, re, nonce = "n1") => assert.rejects(p.oidc.verifyIdToken(p.token(claims), nonce), re);
  await bad(p.claims({ iss: "https://evil.test" }), /iss/);
  await bad(p.claims({ aud: "other" }), /aud/);
  await bad(p.claims({ aud: ["canopy", "other"] }), /azp/);
  await bad(p.claims(), /nonce/, "wrong");
  await bad(p.claims({ exp: Math.floor(p.state.clock / 1000) - 120 }), /expired/);
  await bad(p.claims({ iat: Math.floor(p.state.clock / 1000) + 600 }), /future/);
  assert.ok(await p.oidc.verifyIdToken(p.token(p.claims({ aud: ["canopy", "other"], azp: "canopy" })), "n1"));
  assert.ok(await p.oidc.verifyIdToken(p.token(p.claims({ exp: Math.floor(p.state.clock / 1000) - 30 })), "n1"));
});

test("alg none, HS256 with the public key, tampered payload and wrong key are rejected", async () => {
  const p = provider();
  await assert.rejects(p.oidc.verifyIdToken(p.token(p.claims(), "none"), "n1"), /unsupported alg/);
  await assert.rejects(p.oidc.verifyIdToken(p.token(p.claims(), "HS256"), "n1"), /unsupported alg/);
  const good = p.token(p.claims());
  const [h, , s] = good.split(".");
  await assert.rejects(p.oidc.verifyIdToken(`${h}.${b64(p.claims({ sub: "admin" }))}.${s}`, "n1"), /bad signature/);
  const other = generateKeyPairSync("rsa", { modulusLength: 2048 });
  await assert.rejects(p.oidc.verifyIdToken(p.token(p.claims(), "RS256", "rsa1", other.privateKey), "n1"), /bad signature/);
  await assert.rejects(p.oidc.verifyIdToken("not.a.jwt.at.all", "n1"), /malformed/);
});

test("unknown kid refetches the JWKS at most once per 30 seconds", async () => {
  const p = provider();
  await p.oidc.verifyIdToken(p.token(p.claims()), "n1");
  assert.equal(p.state.fetches.jwks, 1);
  const rotated = generateKeyPairSync("rsa", { modulusLength: 2048 });
  p.state.keys = [p.pub(rotated, "rsa2")];
  await assert.rejects(p.oidc.verifyIdToken(p.token(p.claims(), "RS256", "rsa2", rotated.privateKey), "n1"), /unknown signing key/);
  assert.equal(p.state.fetches.jwks, 1);
  p.state.clock += 31_000;
  assert.ok(await p.oidc.verifyIdToken(p.token(p.claims(), "RS256", "rsa2", rotated.privateKey), "n1"));
  assert.equal(p.state.fetches.jwks, 2);
});

test("discovery issuer mismatch fails", async () => {
  const oidc = createOidc({ issuer: ISS, clientId: "c", clientSecret: "s", scopes: [], redirectUri: "x", fetch: async () => ({ ok: true, json: async () => ({ issuer: "https://other.test" }) }) });
  await assert.rejects(oidc.authorizeUrl({ state: "s", nonce: "n", codeChallenge: "c" }), /issuer mismatch/);
});

test("authorize URL carries PKCE S256, state and nonce", async () => {
  const p = provider();
  const verifier = newVerifier();
  assert.equal(Buffer.from(verifier, "base64url").length, 32);
  const u = new URL(await p.oidc.authorizeUrl({ state: "st", nonce: "no", codeChallenge: challengeFor(verifier) }));
  assert.equal(u.searchParams.get("code_challenge_method"), "S256");
  assert.equal(u.searchParams.get("code_challenge"), challengeFor(verifier));
  assert.equal(u.searchParams.get("state"), "st");
  assert.equal(u.searchParams.get("nonce"), "no");
  assert.equal(u.searchParams.get("scope"), "openid groups");
});

test("token exchange uses basic auth, or post only when discovery lists only post", async () => {
  const basic = provider();
  await basic.oidc.exchange("code", "ver");
  const req = basic.state.tokenRequests[0];
  assert.match(req.headers.authorization, /^Basic /);
  assert.ok(!req.body.includes("client_secret"));
  assert.ok(req.body.includes("code_verifier=ver"));
  const post = provider({ authMethods: ["client_secret_post"] });
  await post.oidc.exchange("code", "ver");
  const r2 = post.state.tokenRequests[0];
  assert.equal(r2.headers.authorization, undefined);
  assert.ok(r2.body.includes("client_secret=sec"));
});

test("refresh posts a refresh_token grant with client auth; a refreshed ID token verifies without a nonce", async () => {
  const p = provider();
  await p.oidc.refresh("rt-1");
  const req = p.state.tokenRequests[0];
  const body = new URLSearchParams(req.body);
  assert.equal(body.get("grant_type"), "refresh_token");
  assert.equal(body.get("refresh_token"), "rt-1");
  assert.match(req.headers.authorization, /^Basic /);
  const { nonce: _n, ...noNonce } = p.claims();
  assert.equal((await p.oidc.verifyIdToken(p.token(noNonce), null)).sub, "u1");
  await assert.rejects(p.oidc.verifyIdToken(p.token(noNonce), undefined), /nonce/);
});

test("issuer with a trailing slash discovers at a single-slash URL", async () => {
  const urls = [];
  const oidc = createOidc({ issuer: `${ISS}/`, clientId: "c", clientSecret: "s", scopes: [], redirectUri: "x", fetch: async (u) => { urls.push(u); return { ok: true, json: async () => ({ issuer: `${ISS}/`, authorization_endpoint: `${ISS}/auth` }) }; } });
  await oidc.authorizeUrl({ state: "s", nonce: "n", codeChallenge: "c" });
  assert.equal(urls[0], `${ISS}/.well-known/openid-configuration`);
});
