import { pairPage, unlockPage, phoneManifest } from "./phonePages.mjs";
import { fromBrowserElsewhere, crossSite, cspFor, proxied } from "./httpGuard.mjs";
import { json, readBody } from "./http.mjs";

// Files a phone may load before Face ID: the pages' font, icon and stylesheet.
const PHONE_PUBLIC = new Set(["/fonts/ibm-plex-sans.woff2", "/phone-icon.png", "/app.css"]);

export function createPhoneRoutes({ phone, isLocal, tsHost, refreshTailscale, tsLogin, phoneToken, serveStatic, localName }) {
  // The pages and calls a phone uses before it is signed in. Returns true when it answered.
  function phoneRoute(req, res, pathname, url) {
    const m = req.method;
    if (m === "GET" && PHONE_PUBLIC.has(pathname)) { serveStatic(req, res, pathname); return true; }
    if (pathname !== "/pair" && pathname !== "/unlock" && !pathname.startsWith("/phone/")) return false;
    if (fromBrowserElsewhere(req) || (m !== "GET" && crossSite(req))) { res.writeHead(403); res.end(); return true; }
    const ctx = { origin: `https://${tsHost()}`, rpId: tsHost(), login: tsLogin(req) };
    const page = (html) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "content-security-policy": cspFor(html) }); res.end(html); };
    const answer = (fn) => { try { json(res, 200, fn(), { "cache-control": "no-store" }); } catch (err) { json(res, err.status ?? 500, { error: err.message }); } };
    const signIn = ({ token, remember }) => { res.setHeader("set-cookie", [`canopy_phone=${token}; HttpOnly; Secure; SameSite=Strict; Path=/`, `canopy_phone_ui=${remember ? "1" : "s"}; Secure; SameSite=Strict; Path=/`]); return { ok: true }; };
    if (m === "GET" && pathname === "/pair") page(pairPage(localName()));
    else if (m === "GET" && pathname === "/unlock") page(unlockPage(localName()));
    else if (m === "GET" && pathname === "/phone/manifest.webmanifest") { res.writeHead(200, { "content-type": "application/manifest+json" }); res.end(phoneManifest(localName())); }
    else if (m === "GET" && pathname === "/phone/status") answer(() => phone.status(url.searchParams.get("ticket") ?? ""));
    else if (m === "POST" && pathname === "/phone/claim") readBody(req, res, (b) => answer(() => phone.claim(String(b.code ?? ""), ctx.login)));
    else if (m === "POST" && pathname === "/phone/register") readBody(req, res, (b) => answer(() => signIn(phone.register(String(b.ticket ?? ""), b, ctx))));
    else if (m === "POST" && pathname === "/phone/challenge") answer(() => phone.challenge(ctx.login));
    else if (m === "POST" && pathname === "/phone/unlock") readBody(req, res, (b) => answer(() => signIn(phone.unlock(b, ctx))));
    else if (m === "POST" && pathname === "/phone/lock") answer(() => { phone.lock(phoneToken(req)); res.setHeader("set-cookie", "canopy_phone=; Secure; SameSite=Strict; Path=/; Max-Age=0"); return { ok: true }; });
    else { res.writeHead(404); res.end(); }
    return true;
  }

  // Settings > Phone access. Pairing starts only from a Canopy window on this PC, never over the network.
  function phoneAdmin(req, res, pathname) {
    const m = req.method;
    if (pathname !== "/api/phones" && !pathname.startsWith("/api/phone/") && !pathname.startsWith("/api/phones/")) return false;
    if (!isLocal(req.socket.remoteAddress ?? "") || proxied(req) || crossSite(req)) { json(res, 403, { error: "Phones are paired from Canopy on this PC." }); return true; }
    const answer = (fn) => Promise.resolve().then(fn).then((v) => json(res, 200, v, { "cache-control": "no-store" }), (err) => json(res, err.status ?? 500, { error: err.message }));
    if (m === "GET" && pathname === "/api/phones") answer(async () => ({ host: tsHost() || await refreshTailscale(), phones: phone.list() }));
    else if (m === "POST" && pathname === "/api/phone/pair") answer(async () => {
      const host = tsHost() || await refreshTailscale();
      if (!host) throw Object.assign(new Error("Tailscale is not running or not signed in on this PC."), { status: 409 });
      const p = phone.start();
      return { url: `https://${host}/pair#${p.code}`, expires: p.expires };
    });
    else if (m === "GET" && pathname === "/api/phone/pair") answer(() => phone.pending());
    else if (m === "DELETE" && pathname === "/api/phone/pair") answer(() => { phone.cancel(); return { ok: true }; });
    else if (m === "POST" && pathname === "/api/phone/pair/decide") readBody(req, res, (b) => answer(() => phone.decide(b.approve === true)));
    else if (m === "POST" && pathname === "/api/phones/signout") answer(() => { phone.signOutAll(); return { ok: true }; });
    else if (m === "GET" && pathname === "/api/phones/log") answer(() => ({ entries: phone.log() }));
    else if (m === "DELETE" && /^\/api\/phones\/[\w-]+$/.test(pathname)) answer(() => { phone.remove(pathname.slice(12)); return { ok: true }; });
    else json(res, 404, { error: "not found" });
    return true;
  }

  return { phoneRoute, phoneAdmin };
}
