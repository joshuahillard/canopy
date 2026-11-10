import { createHash, createPublicKey, randomBytes, constants, verify } from "node:crypto";

const SKEW = 60;
const JWKS_REFETCH_MS = 30_000;
const ALGS = {
  RS256: { hash: "sha256", kty: "RSA" },
  RS384: { hash: "sha384", kty: "RSA" },
  RS512: { hash: "sha512", kty: "RSA" },
  PS256: { hash: "sha256", kty: "RSA", pss: 32 },
  ES256: { hash: "sha256", kty: "EC", crv: "P-256" },
  ES384: { hash: "sha384", kty: "EC", crv: "P-384" },
};

const b64u = (buf) => Buffer.from(buf).toString("base64url");
export const newVerifier = () => b64u(randomBytes(32));
export const challengeFor = (verifier) => b64u(createHash("sha256").update(verifier).digest());
export const randomToken = (n = 16) => b64u(randomBytes(n));

export function createOidc({ issuer, clientId, clientSecret, scopes, groupsClaim = "groups", redirectUri, fetch: doFetch = fetch, now = Date.now }) {
  let discovery = null;
  let jwks = null;
  let jwksAt = -Infinity;

  // A provider that stops answering must not hold a user's request open, so every call gives up after 10 seconds.
  async function getJson(url, init) {
    const res = await doFetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw Object.assign(new Error(`${url} returned ${res.status}`), { status: res.status });
    return res.json();
  }

  async function discover() {
    if (discovery) return discovery;
    const doc = await getJson(`${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`);
    if (doc.issuer !== issuer) throw new Error("discovery issuer mismatch");
    discovery = doc;
    return doc;
  }

  async function loadJwks(force) {
    if (jwks && !force) return jwks;
    jwksAt = now();
    jwks = (await getJson((await discover()).jwks_uri)).keys ?? [];
    return jwks;
  }

  async function findKey(kid, alg) {
    const match = (keys) => keys.find((k) => (kid === undefined || k.kid === kid) && k.kty === ALGS[alg].kty && (!k.use || k.use === "sig"));
    let key = match(await loadJwks(false));
    if (!key && now() - jwksAt >= JWKS_REFETCH_MS) key = match(await loadJwks(true));
    if (!key) throw new Error("unknown signing key");
    return key;
  }

  async function tokenRequest(fields) {
    const d = await discover();
    const methods = d.token_endpoint_auth_methods_supported;
    const postOnly = Array.isArray(methods) && methods.includes("client_secret_post") && !methods.includes("client_secret_basic");
    const params = new URLSearchParams(fields);
    const headers = { "content-type": "application/x-www-form-urlencoded", accept: "application/json" };
    if (postOnly) { params.set("client_id", clientId); params.set("client_secret", clientSecret); }
    else headers.authorization = `Basic ${Buffer.from(`${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`).toString("base64")}`;
    return getJson(d.token_endpoint, { method: "POST", headers, body: params.toString() });
  }

  return {
    async authorizeUrl({ state, nonce, codeChallenge }) {
      const d = await discover();
      const u = new URL(d.authorization_endpoint);
      u.search = new URLSearchParams({
        response_type: "code", client_id: clientId, redirect_uri: redirectUri, scope: scopes.join(" "),
        state, nonce, code_challenge: codeChallenge, code_challenge_method: "S256",
      }).toString();
      return u.toString();
    },

    async exchange(code, codeVerifier) {
      const tokens = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: redirectUri, code_verifier: codeVerifier });
      if (!tokens.id_token) throw new Error("token response has no id_token");
      return tokens;
    },

    refresh: (refreshToken) => tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken }),

    // nonce null: an ID token from a refresh grant, which carries no nonce of ours.
    async verifyIdToken(idToken, nonce) {
      const parts = String(idToken).split(".");
      if (parts.length !== 3) throw new Error("malformed id token");
      let header, claims;
      try {
        header = JSON.parse(Buffer.from(parts[0], "base64url").toString());
        claims = JSON.parse(Buffer.from(parts[1], "base64url").toString());
      } catch { throw new Error("malformed id token"); }
      if (!Object.hasOwn(ALGS, header.alg)) throw new Error(`unsupported alg ${header.alg}`);
      const spec = ALGS[header.alg];
      const jwk = await findKey(header.kid, header.alg);
      if (spec.crv && jwk.crv !== spec.crv) throw new Error("key curve does not match alg");
      const key = createPublicKey({ key: jwk, format: "jwk" });
      const opts = { key, dsaEncoding: "ieee-p1363" };
      if (spec.pss) { opts.padding = constants.RSA_PKCS1_PSS_PADDING; opts.saltLength = spec.pss; }
      const ok = verify(spec.hash, Buffer.from(`${parts[0]}.${parts[1]}`), opts, Buffer.from(parts[2], "base64url"));
      if (!ok) throw new Error("bad signature");

      const d = await discover();
      if (claims.iss !== d.issuer || claims.iss !== issuer) throw new Error("bad iss");
      const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
      if (!aud.includes(clientId)) throw new Error("bad aud");
      if (aud.length > 1 && claims.azp !== clientId) throw new Error("bad azp");
      const t = Math.floor(now() / 1000);
      if (typeof claims.exp !== "number" || claims.exp + SKEW < t) throw new Error("token expired");
      if (typeof claims.iat !== "number" || claims.iat - SKEW > t) throw new Error("token issued in the future");
      if (nonce !== null && (!nonce || claims.nonce !== nonce)) throw new Error("bad nonce");
      if (typeof claims.sub !== "string" || !claims.sub) throw new Error("missing sub");
      return { sub: claims.sub, email: claims.email ?? "", name: claims.name ?? "", groups: claims[groupsClaim] };
    },
  };
}
