// Phone access: a phone pairs at this PC (QR code, a matched number approved on the PC, then a passkey behind the phone's own lock),
// and after that opens Canopy over the Tailscale address with Face ID, Touch ID, fingerprint or passcode every time.
import { createHash, createPublicKey, randomBytes, randomInt, timingSafeEqual, verify } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { writeAtomic } from "./jsonFile.mjs";
import { fail } from "./http.mjs";

const PAIR_MS = 2 * 60_000, CHALLENGE_MS = 2 * 60_000, IDLE_MS = 15 * 60_000, MAX_MS = 12 * 3600_000;
const LOCK_MS = 10 * 60_000, MAX_FAILS = 5, MAX_UNLOCK_FAILS = 10, MAX_CHALLENGES = 20, ANY_LOGIN = 3, LOG_KEEP = 200;

const b64u = (buf) => Buffer.from(buf).toString("base64url");
const sha256 = (buf) => createHash("sha256").update(buf).digest();
const same = (a, b) => typeof a === "string" && typeof b === "string" && a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Minimal CBOR reader for WebAuthn: integers, byte and text strings, arrays, maps, and true/false/null. */
export function cbor(buf, at = 0) {
  if (at >= buf.length) throw fail(400, "truncated CBOR");
  const head = buf[at++], major = head >> 5, info = head & 31;
  let n = info;
  if (info === 24) n = buf[at++];
  else if (info === 25) { n = buf.readUInt16BE(at); at += 2; }
  else if (info === 26) { n = buf.readUInt32BE(at); at += 4; }
  else if (info === 27) { n = Number(buf.readBigUInt64BE(at)); at += 8; }
  else if (info > 27) throw fail(400, "unsupported CBOR");
  // Every string byte and every array or map item needs at least one byte, so a length past the end is a bad message.
  if (major >= 2 && major <= 5 && n > buf.length - at) throw fail(400, "truncated CBOR");
  if (major === 0) return { value: n, at };
  if (major === 1) return { value: -1 - n, at };
  if (major === 2) return { value: buf.subarray(at, at + n), at: at + n };
  if (major === 3) return { value: buf.subarray(at, at + n).toString("utf8"), at: at + n };
  if (major === 4 || major === 5) {
    const out = major === 4 ? [] : new Map();
    for (let i = 0; i < n; i++) {
      const k = cbor(buf, at); at = k.at;
      if (major === 4) { out.push(k.value); continue; }
      const v = cbor(buf, at); at = v.at;
      out.set(k.value, v.value);
    }
    return { value: out, at };
  }
  if (major === 7 && info >= 20 && info <= 22) return { value: [false, true, null][info - 20], at };
  throw fail(400, "unsupported CBOR");
}

/** Parse authenticator data and check it is for this site with the user present and verified (the phone's lock). */
function readAuthData(authData, rpId, withKey = false) {
  if (authData.length < 37 || !sha256(rpId).equals(authData.subarray(0, 32))) throw fail(400, "passkey is for another site");
  const flags = authData[32];
  if (!(flags & 0x01) || !(flags & 0x04)) throw fail(400, "The phone did not confirm it was you");
  const out = { signCount: authData.readUInt32BE(33) };
  if (withKey) {
    if (!(flags & 0x40) || authData.length < 55) throw fail(400, "no passkey in the reply");
    const len = authData.readUInt16BE(53);
    out.credentialId = b64u(authData.subarray(55, 55 + len));
    const key = cbor(authData, 55 + len).value;
    // Only ES256 on P-256 is requested, which is what iPhone and Android passkeys use.
    if (key.get(1) !== 2 || key.get(3) !== -7 || key.get(-1) !== 1) throw fail(400, "unsupported passkey type");
    const [x, y] = [key.get(-2), key.get(-3)];
    if (!Buffer.isBuffer(x) || !Buffer.isBuffer(y)) throw fail(400, "unsupported passkey type");
    out.jwk = { kty: "EC", crv: "P-256", x: b64u(x), y: b64u(y) };
  }
  return out;
}

function readClientData(text, type, challenge, origin) {
  let c;
  try { c = JSON.parse(Buffer.from(text, "base64url").toString("utf8")); } catch { throw fail(400, "bad client data"); }
  if (c.type !== type || !same(c.challenge, challenge) || c.origin !== origin) throw fail(400, "passkey check failed");
}

/** This PC's Tailscale name (main-pc.tailnet.ts.net), or "" when Tailscale is missing or signed out. */
export function tailscaleName(run) {
  return new Promise((resolve) => run((err, out) => {
    if (err) return resolve("");
    try { resolve(String(JSON.parse(out).Self?.DNSName ?? "").replace(/\.$/, "").toLowerCase()); } catch { resolve(""); }
  }));
}

export function createPhone({ dir, now = Date.now, newSecret = () => b64u(randomBytes(32)), newNumber = () => String(randomInt(0, 1_000_000)).padStart(6, "0") }) {
  const file = path.join(dir, "phones.json");
  let phones;
  const load = () => {
    if (phones) return phones;
    let text;
    try { text = fs.readFileSync(file, "utf8"); } catch (err) {
      if (err.code !== "ENOENT") throw err;
      return (phones = []);
    }
    try {
      const parsed = JSON.parse(text).phones ?? [];
      if (!Array.isArray(parsed)) throw new Error("phones is not a list");
      phones = parsed;
    } catch {
      const bad = `${file}.bad-${new Date().toISOString().replace(/[:.]/g, "-")}`;
      console.error(`phones.json is unreadable; kept as ${bad}`);
      fs.renameSync(file, bad);
      phones = [];
    }
    return phones;
  };
  const save = () => {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    writeAtomic(file, JSON.stringify({ phones }, null, 2));
  };
  const sessions = new Map(); // token -> { phoneId, created, seen }
  const ended = []; // listeners told the token of every session that ends, so open sockets close with it
  const challenges = new Map(); // challenge -> { exp, login }
  // Strikes and locks per Tailscale login, so one login cannot lock out another. The old totals stay as an upper bound, ANY_LOGIN times higher.
  const byLogin = { claim: new Map(), unlock: new Map() };
  let pairing = null, fails = [], lockedUntil = 0;
  let unlockFails = [], unlockLockedUntil = 0;
  // Sign-in log: one JSON line per pairing, unlock, failure and removal. Appended; trimmed to LOG_KEEP lines once it doubles.
  // A torn line (a crash mid-write) is skipped, so it never hides the rest.
  const logFile = path.join(dir, "phone-log.jsonl");
  const readLog = () => {
    let text = "";
    try { text = fs.readFileSync(logFile, "utf8"); } catch { return []; }
    return text.split("\n").flatMap((l) => { try { return l ? [JSON.parse(l)] : []; } catch { return []; } });
  };
  let logLines = readLog().length;
  const record = (event, extra = {}) => {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.appendFileSync(logFile, JSON.stringify({ at: new Date(now()).toISOString(), event, ...extra }) + "\n", { mode: 0o600 });
    if (++logLines < 2 * LOG_KEEP) return;
    const keep = readLog().slice(-LOG_KEEP);
    writeAtomic(logFile, keep.map((l) => JSON.stringify(l)).join("\n") + "\n");
    logLines = keep.length;
  };

  const end = (token) => { sessions.delete(token); for (const fn of ended) fn(token); };
  const drop = (id) => {
    phones = load().filter((p) => p.id !== id);
    for (const [t, s] of sessions) if (s.phoneId === id) end(t);
    save();
  };
  // Sessions live in memory, so after a restart a phone that is not remembered can never be signed in again: forget it.
  const forgetUnremembered = () => {
    const live = new Set([...sessions.values()].map((s) => s.phoneId));
    if (load().some((p) => !p.remember && !live.has(p.id))) { phones = phones.filter((p) => p.remember || live.has(p.id)); save(); }
  };
  forgetUnremembered();
  const sweep = () => {
    for (const [t, s] of sessions) if (now() - s.seen > IDLE_MS || now() - s.created > MAX_MS) end(t);
    forgetUnremembered();
  };
  const lockedFor = (kind, login) => Math.max(0, (byLogin[kind].get(login)?.until ?? 0) - now());
  const strikeLogin = (kind, login, max) => {
    const e = byLogin[kind].get(login) ?? { fails: [], until: 0 };
    e.fails = [...e.fails.filter((t) => now() - t < LOCK_MS), now()];
    if (e.fails.length >= max) { e.until = now() + LOCK_MS; e.fails = []; }
    byLogin[kind].set(login, e);
    return e.until > now();
  };
  const strike = () => {
    fails = [...fails.filter((t) => now() - t < LOCK_MS), now()];
    if (fails.length >= MAX_FAILS * ANY_LOGIN) { lockedUntil = now() + LOCK_MS; fails = []; pairing = null; }
  };
  const livePairing = () => (pairing && now() < pairing.expires ? pairing : (pairing = null));
  const openSession = (phone) => {
    const token = newSecret();
    sessions.set(token, { phoneId: phone.id, created: now(), seen: now() });
    phone.lastUsed = new Date(now()).toISOString();
    save();
    return token;
  };

  /** Check an unlock reply against the phone's passkey. Returns the phone. */
  const checkUnlock = (body, { origin, rpId, login }) => {
    const phone = load().find((p) => p.credentialId === body.id && p.login === login);
    if (!phone) throw fail(403, "This phone is not paired with this PC.");
    const clientData = Buffer.from(String(body.clientDataJSON), "base64url");
    let challenge;
    try { challenge = JSON.parse(clientData.toString("utf8")).challenge; } catch { throw fail(400, "bad client data"); }
    if (!challenges.has(challenge) || now() >= challenges.get(challenge).exp) throw fail(403, "Unlock took too long. Try again.");
    challenges.delete(challenge);
    readClientData(body.clientDataJSON, "webauthn.get", challenge, origin);
    const authData = Buffer.from(String(body.authenticatorData), "base64url");
    const { signCount } = readAuthData(authData, rpId);
    const ok = verify("sha256", Buffer.concat([authData, sha256(clientData)]), { key: createPublicKey({ key: phone.jwk, format: "jwk" }), dsaEncoding: "der" }, Buffer.from(String(body.signature), "base64url"));
    if (!ok) throw fail(403, "Unlock check failed.");
    // Synced passkeys (iPhone, Android) report 0; a counter that moves backwards means a copied key.
    if ((signCount || phone.signCount) && signCount <= phone.signCount) throw fail(403, "This passkey looks copied. Remove the phone and pair again.");
    phone.signCount = signCount;
    return phone;
  };

  return {
    /** At the PC: start a pairing. One at a time; refused while locked after failed tries. */
    start() {
      if (now() < lockedUntil) throw fail(429, `Add phone is locked for ${Math.ceil((lockedUntil - now()) / 60_000)} min after failed tries.`);
      pairing = { code: newSecret(), expires: now() + PAIR_MS, state: "waiting" };
      return { code: pairing.code, expires: new Date(pairing.expires).toISOString() };
    },
    /** At the PC: what the pairing is waiting on, with the number to compare once a phone has scanned. */
    pending() {
      const p = livePairing();
      return p ? { state: p.state, number: p.state === "claimed" ? p.number : null, expires: new Date(p.expires).toISOString() } : { state: "none" };
    },
    /** At the PC: approve when the numbers match. Deny counts as a failed try. */
    decide(approve) {
      const p = livePairing();
      if (!p || p.state !== "claimed") throw fail(409, "No phone is waiting.");
      if (approve) { p.state = "approved"; p.challenge = newSecret(); p.expires = now() + PAIR_MS; return { state: p.state }; }
      record("denied", { login: p.login });
      pairing = null; strikeLogin("claim", p.login, MAX_FAILS); strike();
      return { state: "denied" };
    },
    cancel() { pairing = null; },
    /** Phone: it scanned the code. It gets a ticket for the next calls and the number to compare. */
    claim(code, login) {
      const p = livePairing();
      if (!login) throw fail(403, "Open this from a device signed in to your Tailscale.");
      if (lockedFor("claim", login)) throw fail(429, `This Tailscale login is locked out of pairing for ${Math.ceil(lockedFor("claim", login) / 60_000)} min after failed tries.`);
      if (!p || p.state !== "waiting" || !same(code, p.code)) {
        if (p && !same(code, p.code)) { strikeLogin("claim", login, MAX_FAILS); strike(); }
        throw fail(403, "This code has expired or was already used. Make a new one on the PC.");
      }
      Object.assign(p, { state: "claimed", number: newNumber(), ticket: newSecret(), login, expires: now() + PAIR_MS });
      return { ticket: p.ticket, number: p.number };
    },
    /** Phone: poll after claiming. Once approved it gets what passkey setup needs. */
    status(ticket) {
      const p = livePairing();
      if (!p || !same(ticket, p.ticket)) return { state: "gone" };
      return p.state === "approved" ? { state: p.state, challenge: p.challenge } : { state: p.state };
    },
    /** Phone: the phone made a passkey. Check it, save the phone, and sign it in. */
    register(ticket, body, { origin, rpId, login }) {
      const p = livePairing();
      if (!p || p.state !== "approved" || !same(ticket, p.ticket) || p.login !== login) throw fail(403, "This pairing is no longer open.");
      let auth;
      try {
        readClientData(body.clientDataJSON, "webauthn.create", p.challenge, origin);
        const att = cbor(Buffer.from(String(body.attestationObject), "base64url")).value;
        const authData = att instanceof Map && att.get("authData");
        if (!Buffer.isBuffer(authData)) throw fail(400, "no passkey in the reply");
        auth = readAuthData(authData, rpId, true);
      } catch (err) {
        throw err.status ? err : fail(400, "bad passkey reply");
      }
      pairing = null; fails = [];
      const phone = { id: b64u(randomBytes(9)), name: String(body.name || "iPhone").slice(0, 40), login, credentialId: auth.credentialId, jwk: auth.jwk, signCount: auth.signCount, remember: body.remember !== false, created: new Date(now()).toISOString(), lastUsed: null };
      load().push(phone);
      record("paired", { phone: phone.name, id: phone.id, login, remember: phone.remember });
      const token = openSession(phone);
      return { token, remember: phone.remember, phone: { id: phone.id, name: phone.name } };
    },
    /** Phone: a fresh challenge for unlock, with the passkeys this PC knows for that Tailscale login. */
    challenge(login) {
      if (!login) throw fail(403, "Open this from a device signed in to your Tailscale.");
      for (const [c, v] of challenges) if (now() >= v.exp) challenges.delete(c);
      if ([...challenges.values()].filter((v) => v.login === login).length >= MAX_CHALLENGES || challenges.size >= MAX_CHALLENGES * ANY_LOGIN) throw fail(429, "Too many unlock attempts. Wait two minutes.");
      const challenge = newSecret();
      challenges.set(challenge, { exp: now() + CHALLENGE_MS, login });
      return { challenge, allow: load().filter((p) => p.login === login).map((p) => p.credentialId) };
    },
    /** Phone: check the unlock signature and sign it in. Ten failures in ten minutes stop unlocks for ten minutes. */
    unlock(body, ctx) {
      if (!ctx.login) throw fail(403, "Open this from a device signed in to your Tailscale.");
      if (lockedFor("unlock", ctx.login) || now() < unlockLockedUntil) throw fail(429, `Unlock is paused for ${Math.ceil(Math.max(lockedFor("unlock", ctx.login), unlockLockedUntil - now()) / 60_000)} min after failed tries.`);
      try {
        const phone = checkUnlock(body, ctx);
        record("unlocked", { phone: phone.name, id: phone.id, login: ctx.login });
        const token = openSession(phone);
        return { token, remember: phone.remember };
      } catch (err) {
        unlockFails = [...unlockFails.filter((t) => now() - t < LOCK_MS), now()];
        record("unlock failed", { login: ctx.login, reason: err.message });
        if (strikeLogin("unlock", ctx.login, MAX_UNLOCK_FAILS)) record("unlock paused", { login: ctx.login });
        if (unlockFails.length >= MAX_UNLOCK_FAILS * ANY_LOGIN) { unlockLockedUntil = now() + LOCK_MS; unlockFails = []; record("unlock paused", { login: ctx.login }); }
        throw err;
      }
    },
    /** The sign-in log, newest first. */
    log: (limit = 50) => readLog().slice(-limit).reverse(),
    /** The signed-in phone behind a session token, or null. Ends idle and old sessions. */
    session(token, login) {
      sweep();
      const s = token && sessions.get(token);
      if (!s) return null;
      const phone = load().find((p) => p.id === s.phoneId);
      if (!phone || phone.login !== login) { end(token); forgetUnremembered(); return null; }
      s.seen = now();
      return phone;
    },
    /** Ends idle and old sessions; the server runs it each minute so a phone on WebSockets alone still hits the 12-hour limit. */
    sweep,
    /** An open socket counts as use, so a phone working only over WebSockets is not timed out. */
    touch(token) { const s = sessions.get(token); if (s) s.seen = now(); },
    onEnd(fn) { ended.push(fn); },
    /** End one session; a phone that is not remembered is forgotten with it. */
    lock(token) {
      if (sessions.has(token)) end(token);
      forgetUnremembered();
    },
    list: () => load().map(({ id, name, login, remember, created, lastUsed }) => ({ id, name, login, remember, created, lastUsed, signedIn: [...sessions.values()].some((s) => s.phoneId === id) })),
    remove(id) {
      const phone = load().find((p) => p.id === id);
      if (!phone) throw fail(404, "No such phone.");
      drop(id);
      record("removed", { phone: phone.name, id });
    },
    signOutAll() { for (const t of [...sessions.keys()]) end(t); forgetUnremembered(); record("signed out all"); },
  };
}
