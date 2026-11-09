import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { cbor, createPhone, tailscaleName } from "./phone.mjs";

const HOST = "main-pc.tail0000.ts.net", ORIGIN = `https://${HOST}`, LOGIN = "josh@example.com";
const ctx = { origin: ORIGIN, rpId: HOST, login: LOGIN };
const scratch = () => fs.mkdtempSync(path.join(os.tmpdir(), "canopy-phone-scratch-"));
const sha = (b) => createHash("sha256").update(b).digest();
const b64u = (b) => Buffer.from(b).toString("base64url");

// A tiny CBOR writer, enough for an attestation object and a COSE key.
function enc(v) {
  const head = (major, n) => n < 24 ? Buffer.from([major << 5 | n]) : n < 256 ? Buffer.from([major << 5 | 24, n]) : Buffer.from([major << 5 | 25, n >> 8, n & 255]);
  if (typeof v === "number") return v >= 0 ? head(0, v) : head(1, -1 - v);
  if (typeof v === "string") return Buffer.concat([head(3, Buffer.byteLength(v)), Buffer.from(v)]);
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v]);
  const entries = [...v.entries()];
  return Buffer.concat([head(5, entries.length), ...entries.flatMap(([k, x]) => [enc(k), enc(x)])]);
}

/** A fake iPhone passkey: real P-256 keys and real WebAuthn byte layouts. */
function fakePhone({ rpId = HOST, origin = ORIGIN, flags = 0x05 } = {}) {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = publicKey.export({ format: "jwk" });
  const credId = Buffer.from("credential-id-123");
  const clientData = (type, challenge) => b64u(JSON.stringify({ type, challenge, origin }));
  return {
    id: b64u(credId),
    create(challenge) {
      const cose = enc(new Map([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(jwk.x, "base64url")], [-3, Buffer.from(jwk.y, "base64url")]]));
      const authData = Buffer.concat([sha(rpId), Buffer.from([flags | 0x40]), Buffer.alloc(4), Buffer.alloc(16), Buffer.from([0, credId.length]), credId, cose]);
      return { clientDataJSON: clientData("webauthn.create", challenge), attestationObject: b64u(enc(new Map([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]))) };
    },
    get(challenge, count = 0) {
      const cd = clientData("webauthn.get", challenge);
      const authData = Buffer.concat([sha(rpId), Buffer.from([flags]), Buffer.from([0, 0, 0, count])]);
      const signature = sign("sha256", Buffer.concat([authData, sha(Buffer.from(cd, "base64url"))]), privateKey);
      return { id: b64u(credId), clientDataJSON: cd, authenticatorData: b64u(authData), signature: b64u(signature) };
    },
  };
}

function clock() { let t = 1_000_000; const now = () => t; now.add = (ms) => { t += ms; }; return now; }

function paired({ remember = true } = {}) {
  const dir = scratch(), now = clock();
  const phone = createPhone({ dir, now });
  const device = fakePhone();
  const { code } = phone.start();
  const { ticket, number } = phone.claim(code, LOGIN);
  assert.match(number, /^\d{6}$/);
  assert.equal(phone.pending().number, number);
  phone.decide(true);
  const { challenge } = phone.status(ticket);
  const { token } = phone.register(ticket, { ...device.create(challenge), remember }, ctx);
  return { dir, now, phone, device, token, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test("cbor reads ints, strings, bytes, arrays and maps", () => {
  const m = cbor(enc(new Map([[1, 2], [-1, 1], ["a", "b"], [3, Buffer.from([7, 8])]]))).value;
  assert.equal(m.get(1), 2); assert.equal(m.get(-1), 1); assert.equal(m.get("a"), "b"); assert.deepEqual([...m.get(3)], [7, 8]);
});

test("pair by QR, matched number and Face ID, then unlock with Face ID", () => {
  const t = paired();
  try {
    assert.equal(t.phone.session(t.token, LOGIN).name, "iPhone");
    assert.equal(fs.statSync(path.join(t.dir, "phones.json")).isFile(), true);
    const { challenge, allow } = t.phone.challenge(LOGIN);
    assert.deepEqual(allow, [t.device.id]);
    const { token } = t.phone.unlock(t.device.get(challenge), ctx);
    assert.ok(t.phone.session(token, LOGIN));
    // A challenge works once.
    assert.throws(() => t.phone.unlock(t.device.get(challenge), ctx), /took too long/);
  } finally { t.done(); }
});

test("a pairing code works once and expires after 2 minutes", () => {
  const dir = scratch(), now = clock();
  try {
    const phone = createPhone({ dir, now });
    const { code } = phone.start();
    phone.claim(code, LOGIN);
    assert.throws(() => phone.claim(code, LOGIN), /expired or was already used/);
    const second = phone.start();
    now.add(2 * 60_000 + 1);
    assert.throws(() => phone.claim(second.code, LOGIN), /expired/);
    assert.throws(() => phone.claim(phone.start().code, ""), /Tailscale/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("five wrong codes lock Add phone for 10 minutes; Deny counts as a wrong try", () => {
  const dir = scratch(), now = clock();
  try {
    const phone = createPhone({ dir, now });
    phone.start();
    for (let i = 0; i < 4; i++) assert.throws(() => phone.claim("wrong", LOGIN), { status: 403 });
    const { code } = phone.start();
    phone.claim(code, LOGIN);
    assert.equal(phone.decide(false).state, "denied");
    assert.throws(() => phone.claim("wrong", LOGIN), { status: 429 });
    for (const other of ["b@x", "c@x"]) for (let i = 0; i < 5; i++) { phone.start(); assert.throws(() => phone.claim("wrong", other), { status: 403 }); }
    assert.throws(() => phone.start(), { status: 429 });
    now.add(10 * 60_000);
    assert.ok(phone.start().code);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("Face ID setup is refused before the PC approves", () => {
  const dir = scratch(), now = clock();
  try {
    const phone = createPhone({ dir, now });
    const { ticket } = phone.claim(phone.start().code, LOGIN);
    assert.equal(phone.status(ticket).challenge, undefined);
    assert.throws(() => phone.register(ticket, fakePhone().create("x"), ctx), /no longer open/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("passkeys for another site, without Face ID, or with a bad signature are refused", () => {
  for (const bad of [{ rpId: "evil.example" }, { origin: "https://evil.example" }, { flags: 0x01 }]) {
    const dir = scratch(), now = clock();
    try {
      const phone = createPhone({ dir, now });
      const { ticket } = phone.claim(phone.start().code, LOGIN);
      phone.decide(true);
      assert.throws(() => phone.register(ticket, fakePhone(bad).create(phone.status(ticket).challenge), ctx), { status: 400 });
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  const t = paired();
  try {
    const forged = fakePhone().get(t.phone.challenge(LOGIN).challenge);
    assert.throws(() => t.phone.unlock({ ...forged, id: t.device.id }, ctx), /Face ID check failed/);
  } finally { t.done(); }
});

test("a session needs the same Tailscale login and ends after 15 idle minutes", () => {
  const t = paired();
  try {
    assert.equal(t.phone.session(t.token, "someone@else.com"), null);
    const fresh = t.phone.unlock(t.device.get(t.phone.challenge(LOGIN).challenge), ctx).token;
    t.now.add(14 * 60_000);
    assert.ok(t.phone.session(fresh, LOGIN));
    t.now.add(15 * 60_000 + 1);
    assert.equal(t.phone.session(fresh, LOGIN), null);
    assert.equal(t.phone.list().length, 1, "a remembered phone stays paired");
  } finally { t.done(); }
});

test("a phone that is not remembered is forgotten when its session ends", () => {
  const t = paired({ remember: false });
  try {
    t.phone.lock(t.token);
    assert.equal(t.phone.list().length, 0);
    assert.deepEqual(t.phone.challenge(LOGIN).allow, []);
  } finally { t.done(); }
});

test("remove and sign out everywhere end sessions", () => {
  const t = paired();
  try {
    t.phone.signOutAll();
    assert.equal(t.phone.session(t.token, LOGIN), null);
    assert.equal(t.phone.list().length, 1);
    t.phone.remove(t.phone.list()[0].id);
    assert.equal(t.phone.list().length, 0);
    assert.throws(() => t.phone.unlock(t.device.get(t.phone.challenge(LOGIN).challenge), ctx), /not paired/);
  } finally { t.done(); }
});

test("a sign counter that goes backwards is refused", () => {
  const t = paired();
  try {
    t.phone.unlock(t.device.get(t.phone.challenge(LOGIN).challenge, 5), ctx);
    assert.throws(() => t.phone.unlock(t.device.get(t.phone.challenge(LOGIN).challenge, 3), ctx), /copied/);
  } finally { t.done(); }
});

test("tailscaleName reads Self.DNSName, empty when Tailscale is missing", async () => {
  assert.equal(await tailscaleName((cb) => cb(null, JSON.stringify({ Self: { DNSName: "Main-PC.tail0000.ts.net." } }))), "main-pc.tail0000.ts.net");
  assert.equal(await tailscaleName((cb) => cb(new Error("ENOENT"))), "");
});

// ---- Through the server, as Tailscale Serve delivers it ----
import http from "node:http";
import { createServer } from "./server.mjs";
import { createAuth } from "./auth.mjs";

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
    r.end(body === undefined ? undefined : JSON.stringify(body));
  });
}
// What tailscaled adds when it proxies a tailnet request to 127.0.0.1:8790.
const serve = (extra = {}) => ({ host: HOST, "x-forwarded-for": "100.71.252.5", "tailscale-user-login": LOGIN, "content-type": "application/json", ...extra });
const cookieOf = (r) => (r.headers["set-cookie"] ?? []).map((c) => c.split(";")[0]).join("; ");

async function withServer(fn) {
  const dir = scratch(), secretsDir = scratch();
  createAuth(secretsDir).accessToken();
  const server = createServer({ dataDir: dir, secretsDir, lookupTailscale: async () => HOST });
  const port = await listen(server);
  try { await fn({ port, access: fs.readFileSync(path.join(secretsDir, "access-token"), "utf8").trim() }); }
  finally { await close(server); fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(secretsDir, { recursive: true, force: true }); }
}

test("server: a tailnet request needs a Face ID session; the old access token does not count there", async () => {
  await withServer(async ({ port, access }) => {
    const page = await req(port, "GET", "/?chat=1", { headers: serve({ accept: "text/html" }) });
    assert.equal(page.status, 303);
    assert.equal(page.headers.location, "/unlock?next=%2F%3Fchat%3D1");
    assert.equal((await req(port, "GET", "/api/sessions", { headers: serve() })).status, 401);
    assert.equal((await req(port, "GET", "/api/sessions", { headers: serve({ "x-canopy-token": access }) })).status, 401);
    assert.notEqual((await req(port, "GET", `/?token=${access}`, { headers: serve() })).headers["set-cookie"]?.[0]?.startsWith("canopy_access"), true);
    const unlock = await req(port, "GET", "/unlock", { headers: serve() });
    assert.equal(unlock.status, 200);
    assert.match(unlock.text, /Unlock with Face ID/);
    assert.match(unlock.headers["content-security-policy"], /script-src 'self' 'sha256-/);
    const bad = await req(port, "GET", "/", { headers: { host: "elsewhere.example" } });
    assert.equal(bad.status, 403);
    assert.equal(bad.headers["content-type"], "text/plain; charset=utf-8");
  });
});

test("server: pairing starts only at the PC, then the phone pairs and reaches the API", async () => {
  await withServer(async ({ port }) => {
    assert.equal((await req(port, "POST", "/api/phone/pair", { headers: serve() })).status, 401);
    assert.equal((await req(port, "POST", "/api/phone/pair", { headers: { "x-forwarded-for": "10.0.0.2" } })).status, 401);
    const start = await req(port, "POST", "/api/phone/pair");
    assert.equal(start.status, 200);
    const { url } = JSON.parse(start.text);
    assert.match(url, new RegExp(`^https://${HOST.replace(/\./g, "\.")}/pair#[A-Za-z0-9_-]{43}$`));
    const claim = JSON.parse((await req(port, "POST", "/phone/claim", { headers: serve(), body: { code: url.split("#")[1] } })).text);
    assert.equal(JSON.parse((await req(port, "GET", "/api/phone/pair")).text).number, claim.number);
    assert.equal((await req(port, "POST", "/api/phone/pair/decide", { headers: { "content-type": "application/json" }, body: { approve: true } })).status, 200);
    const { challenge } = JSON.parse((await req(port, "GET", `/phone/status?ticket=${claim.ticket}`, { headers: serve() })).text);
    const device = fakePhone();
    const reg = await req(port, "POST", "/phone/register", { headers: serve(), body: { ticket: claim.ticket, ...device.create(challenge) } });
    assert.equal(reg.status, 200, reg.text);
    const cookie = cookieOf(reg);
    assert.match(reg.headers["set-cookie"][0], /HttpOnly; Secure; SameSite=Strict/);
    assert.match(reg.headers["set-cookie"][1], /^canopy_phone_ui=1;/, "a remembered phone asks for Face ID again after time away");
    assert.equal((await req(port, "GET", "/api/sessions", { headers: serve({ cookie }) })).status, 200);
    assert.equal((await req(port, "POST", "/api/phone/pair", { headers: serve({ cookie }) })).status, 403, "a signed-in phone still cannot add phones");
    assert.equal((await req(port, "GET", "/api/sessions", { headers: serve({ cookie, "tailscale-user-login": "other@example.com" }) })).status, 401, "a different Tailscale login ends the session");
    assert.equal((await req(port, "GET", "/api/sessions", { headers: serve({ cookie }) })).status, 401);
    const listed = JSON.parse((await req(port, "GET", "/api/phones")).text);
    assert.equal(listed.host, HOST);
    assert.equal(listed.phones.length, 1);
    // Unlock again with Face ID after locking.
    await req(port, "POST", "/phone/lock", { headers: serve({ cookie, origin: ORIGIN }) });
    assert.equal((await req(port, "GET", "/api/sessions", { headers: serve({ cookie }) })).status, 401);
    const c = JSON.parse((await req(port, "POST", "/phone/challenge", { headers: serve(), body: {} })).text);
    const again = await req(port, "POST", "/phone/unlock", { headers: serve(), body: device.get(c.challenge) });
    assert.equal(again.status, 200, again.text);
    assert.equal((await req(port, "GET", "/api/sessions", { headers: serve({ cookie: cookieOf(again) }) })).status, 200);
    assert.equal((await req(port, "POST", "/phone/claim", { headers: serve({ origin: "https://evil.example" }), body: { code: "x" } })).status, 403);
  });
});

// ---- Review fixes ----
import { pairPage, unlockPage } from "./phonePages.mjs";

test("cbor refuses lengths past the end instead of looping", () => {
  const huge = Buffer.from([0xbb, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
  assert.throws(() => cbor(huge), /truncated/);
  assert.throws(() => cbor(Buffer.from([0x5a, 0, 0, 0, 9, 1])), /truncated/);
  assert.throws(() => cbor(Buffer.alloc(0)), /truncated/);
});

test("an unlock reply with a key flag and a giant map is refused without parsing it", () => {
  const t = paired();
  try {
    const { challenge } = t.phone.challenge(LOGIN);
    const good = t.device.get(challenge);
    const authData = Buffer.concat([sha(HOST), Buffer.from([0x45]), Buffer.alloc(4), Buffer.alloc(16), Buffer.from([0, 1, 0]), Buffer.from([0xbb, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff])]);
    const started = Date.now();
    assert.throws(() => t.phone.unlock({ ...good, authenticatorData: b64u(authData) }, ctx), /Face ID check failed/);
    assert.ok(Date.now() - started < 1000);
  } finally { t.done(); }
});

test("ending a session tells the server, for remove, lock, sign out and idle", () => {
  const t = paired();
  try {
    const ended = [];
    t.phone.onEnd((token) => ended.push(token));
    const unlock = () => t.phone.unlock(t.device.get(t.phone.challenge(LOGIN).challenge), ctx).token;
    const a = unlock();
    t.phone.lock(a);
    const b = unlock();
    t.phone.signOutAll();
    const c = unlock();
    t.now.add(15 * 60_000 + 1);
    t.phone.session(null, LOGIN);
    const d = unlock();
    t.phone.touch(d);
    t.phone.remove(t.phone.list()[0].id);
    for (const x of [a, b, c, d]) assert.ok(ended.includes(x), "every session end is reported");
  } finally { t.done(); }
});

test("a phone that is not remembered is forgotten after a restart and when its session idles out", () => {
  const t = paired({ remember: false });
  try {
    assert.equal(createPhone({ dir: t.dir, now: t.now }).list().length, 0, "a restart forgets it");
    t.now.add(15 * 60_000 + 1);
    t.phone.session(null, LOGIN);
    assert.equal(t.phone.list().length, 0, "an idle timeout forgets it");
  } finally { t.done(); }
});

test("wrong codes count only while a pairing is open", () => {
  const dir = scratch(), now = clock();
  try {
    const phone = createPhone({ dir, now });
    for (let i = 0; i < 10; i++) assert.throws(() => phone.claim("junk", LOGIN), { status: 403 });
    assert.ok(phone.start().code, "junk with no pairing open does not lock Add phone");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("the unlock page only follows a path on this site after Face ID", () => {
  const h = unlockPage("MAIN-PC");
  const js = h.slice(h.indexOf("<script>") + 8, h.lastIndexOf("</script>"));
  const line = js.split("\n").find((l) => l.includes("next.indexOf"));
  const check = new Function("next", `${line} return next;`);
  assert.equal(check("/?chat=1"), "/?chat=1");
  for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "evil"]) assert.equal(check(bad), "/", bad);
});

test("server: before Face ID a tailnet device gets only the pages' font, icon and stylesheet", async () => {
  await withServer(async ({ port }) => {
    for (const p of ["/fonts/x", "/fonts/..%2Findex.html", "/app.js"]) assert.equal((await req(port, "GET", p, { headers: serve() })).status, 401, p);
    for (const p of ["/fonts/ibm-plex-sans.woff2", "/phone-icon.png", "/app.css"]) assert.notEqual((await req(port, "GET", p, { headers: serve() })).status, 401, p);
  });
});

// ---- Sign-in log and unlock limits ----
test("the sign-in log records pairing, unlocks, failures and removal, newest first", () => {
  const t = paired();
  try {
    t.phone.unlock(t.device.get(t.phone.challenge(LOGIN).challenge), ctx);
    assert.throws(() => t.phone.unlock(fakePhone().get(t.phone.challenge(LOGIN).challenge), { ...ctx }), { status: 403 });
    t.phone.remove(t.phone.list()[0].id);
    assert.deepEqual(t.phone.log().map((e) => e.event), ["removed", "unlock failed", "unlocked", "paired"]);
    assert.equal(t.phone.log()[1].reason, "Face ID check failed.");
    assert.equal(fs.statSync(path.join(t.dir, "phone-log.jsonl")).isFile(), true);
  } finally { t.done(); }
});

test("ten failed unlocks in ten minutes pause Face ID unlock for ten minutes", () => {
  const t = paired();
  try {
    for (let i = 0; i < 10; i++) assert.throws(() => t.phone.unlock({ id: "nope" }, ctx), { status: 403 });
    const c = t.phone.challenge(LOGIN).challenge;
    assert.throws(() => t.phone.unlock(t.device.get(c), ctx), { status: 429 });
    t.now.add(10 * 60_000);
    assert.ok(t.phone.unlock(t.device.get(t.phone.challenge(LOGIN).challenge), ctx).token);
    assert.ok(t.phone.log().some((e) => e.event === "unlock paused"));
  } finally { t.done(); }
});

test("at most 20 Face ID challenges wait at once", () => {
  const t = paired();
  try {
    for (let i = 0; i < 20; i++) t.phone.challenge(LOGIN);
    assert.throws(() => t.phone.challenge(LOGIN), { status: 429 });
    t.now.add(2 * 60_000);
    assert.ok(t.phone.challenge(LOGIN).challenge);
  } finally { t.done(); }
});

// ---- Review fixes 2026-11-07 ----
test("the sign-in log skips a torn line and trims itself to the last 200 entries", () => {
  const t = paired();
  try {
    const file = path.join(t.dir, "phone-log.jsonl");
    fs.appendFileSync(file, '{"at":"torn');
    fs.appendFileSync(file, "\n");
    t.phone.signOutAll();
    assert.deepEqual(t.phone.log().map((e) => e.event), ["signed out all", "paired"]);
    for (let i = 0; i < 400; i++) t.phone.signOutAll();
    const kept = fs.readFileSync(file, "utf8").trim().split("\n").length;
    assert.ok(kept >= 200 && kept < 400, `kept ${kept} lines`);
    assert.equal(t.phone.log(1)[0].event, "signed out all");
  } finally { t.done(); }
});

test("Face ID challenge and unlock need a Tailscale login and do not count a failure without one", () => {
  const t = paired();
  try {
    assert.throws(() => t.phone.challenge(""), { status: 403 });
    for (let i = 0; i < 12; i++) assert.throws(() => t.phone.unlock({ id: "nope" }, { ...ctx, login: "" }), { status: 403 });
    const r = t.phone.unlock(t.device.get(t.phone.challenge(LOGIN).challenge), ctx);
    assert.ok(r.token);
    assert.equal(r.remember, true);
  } finally { t.done(); }
});

test("sweep ends a session at 12 hours even while a socket keeps touching it", () => {
  const t = paired();
  try {
    for (let h = 0; h < 12; h++) { t.now.add(3600_000); t.phone.touch(t.token); t.phone.sweep(); }
    t.now.add(1);
    t.phone.sweep();
    assert.equal(t.phone.list()[0].signedIn, false);
  } finally { t.done(); }
});

// ---- Bug bash: corrupt store, malformed replies, strike window ----
test("a corrupt phones.json is kept aside, not overwritten", () => {
  for (const bad of ["{not json", JSON.stringify({ phones: "x" })]) {
    const dir = scratch(), now = clock();
    try {
      fs.writeFileSync(path.join(dir, "phones.json"), bad);
      const phone = createPhone({ dir, now });
      assert.deepEqual(phone.list(), []);
      const kept = fs.readdirSync(dir).filter((f) => f.startsWith("phones.json.bad-"));
      assert.equal(kept.length, 1);
      assert.equal(fs.readFileSync(path.join(dir, kept[0]), "utf8"), bad);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
});

test("malformed registration replies are 400", () => {
  const badAtt = (authData) => b64u(enc(new Map([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]])));
  const keyed = (cose) => Buffer.concat([sha(HOST), Buffer.from([0x45]), Buffer.alloc(4), Buffer.alloc(16), Buffer.from([0, 1, 7]), cose]);
  const good = fakePhone();
  const cases = (challenge) => {
    const ok = good.create(challenge);
    return [
      { ...ok, clientDataJSON: b64u("null") },
      { ...ok, attestationObject: b64u(enc(5)) },
      { ...ok, attestationObject: badAtt(keyed(enc(new Map([[1, 2], [3, -7], [-1, 1]])))) },
      { ...ok, attestationObject: badAtt(keyed(Buffer.from([0xa1, 0x01, 0x19]))) },
      { ...ok, attestationObject: b64u(Buffer.from([0xa1, 0x01, 0x19])) },
    ];
  };
  const dir = scratch(), now = clock();
  try {
    const phone = createPhone({ dir, now });
    const { ticket } = phone.claim(phone.start().code, LOGIN);
    phone.decide(true);
    const { challenge } = phone.status(ticket);
    for (const body of cases(challenge)) assert.throws(() => phone.register(ticket, body, ctx), { status: 400 });
    assert.ok(phone.register(ticket, good.create(challenge), ctx).token, "the pairing is still open after bad replies");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("an old strike does not count", () => {
  const dir = scratch(), now = clock();
  try {
    const phone = createPhone({ dir, now });
    phone.start();
    for (let i = 0; i < 4; i++) assert.throws(() => phone.claim("wrong", LOGIN), { status: 403 });
    now.add(10 * 60_000 + 1);
    phone.start();
    assert.throws(() => phone.claim("wrong", LOGIN), { status: 403 });
    assert.ok(phone.start().code, "four old strikes plus one new is not a lock");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("re-claiming with the right code is not a strike", () => {
  const dir = scratch(), now = clock();
  try {
    const phone = createPhone({ dir, now });
    const { code } = phone.start();
    phone.claim(code, LOGIN);
    for (let i = 0; i < 6; i++) assert.throws(() => phone.claim(code, LOGIN), { status: 403 });
    assert.equal(phone.pending().state, "claimed");
    phone.cancel();
    assert.ok(phone.start().code, "Add phone is not locked");
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test("one Tailscale login cannot lock another out of claiming, unlocking or challenges", () => {
  const t = paired();
  try {
    const { code } = t.phone.start();
    for (let i = 0; i < 5; i++) assert.throws(() => t.phone.claim("wrong", "evil@x"), { status: i < 4 ? 403 : 403 });
    assert.throws(() => t.phone.claim(code, "evil@x"), { status: 429 });
    assert.ok(t.phone.claim(code, LOGIN).ticket, "the real login still claims, and the pairing was not burned");
    for (let i = 0; i < 10; i++) assert.throws(() => t.phone.unlock({ id: "nope" }, { ...ctx, login: "evil@x" }), { status: 403 });
    assert.throws(() => t.phone.unlock({ id: "nope" }, { ...ctx, login: "evil@x" }), { status: 429 });
    assert.ok(t.phone.unlock(t.device.get(t.phone.challenge(LOGIN).challenge), ctx).token);
    for (let i = 0; i < 20; i++) t.phone.challenge("evil@x");
    assert.throws(() => t.phone.challenge("evil@x"), { status: 429 });
    assert.ok(t.phone.challenge(LOGIN).challenge);
  } finally { t.done(); }
});

test("the pages a phone installs from keep an opaque status bar, so iOS does not cut the app short", () => {
  for (const html of [pairPage("JOSH-PC"), unlockPage("JOSH-PC")]) assert.match(html, /status-bar-style" content="black">/);
});
