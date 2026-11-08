// Serves Tauri shell updates from the private GitHub release, using this machine's token, so clients never need one.
import { Readable } from "node:stream";
import github from "./connectors/github/index.mjs";
import { defaultCtx } from "./connectors/cli.mjs";

// Compare the numeric parts; at equal cores a release outranks its prerelease.
const cmp = (a, b) => { const x = a.split(/[-+]/)[0].split(".").map(Number), y = b.split(/[-+]/)[0].split(".").map(Number); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || (a.includes("-") ? 0 : 1) - (b.includes("-") ? 0 : 1); };
const REPO = () => process.env.CANOPY_UPDATE_REPO || "joshuahillard/canopy-releases";
const CACHE_MS = 5 * 60_000;

// Token from the environment, else the github connector's resolved gh (which also searches the usual install dirs).
async function ghToken(ctx) {
  const env = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  if (env) return env;
  try {
    const r = await github.call(ctx, ["auth", "token"], { timeout: 10_000 });
    return r.code === 0 ? r.stdout.trim() : "";
  } catch { return ""; }
}

export function createShellUpdate({ fetchImpl = fetch, ctx = defaultCtx(), fetchTimeoutMs = 15_000, getToken = () => ghToken(ctx) } = {}) {
  let cached;
  let missedAt = 0;
  // No token (no gh, not signed in, or CANOPY_UPDATE_PUBLIC=1) means anonymous requests against a public repo.
  // A missing token is retried after a minute, so signing in to gh later works without restarting the server.
  const token = async () => {
    if (process.env.CANOPY_UPDATE_PUBLIC === "1") return "";
    if (cached) return cached;
    if (Date.now() - missedAt < 60_000) return "";
    cached = (await getToken()) || "";
    if (!cached) missedAt = Date.now();
    return cached;
  };
  const send = (url, accept, signal, t) => fetchImpl(url, { headers: { ...(t ? { Authorization: `Bearer ${t}` } : {}), Accept: accept, "User-Agent": "canopy" }, signal });
  const gh = async (url, accept, signal = AbortSignal.timeout(fetchTimeoutMs)) => {
    const t = await token();
    const r = await send(url, accept, signal, t);
    if (r.status !== 401 || !t) return r;
    // A rejected token may have been replaced by a new gh sign-in; read it again once.
    cached = undefined;
    missedAt = 0;
    const fresh = await token();
    return fresh && fresh !== t ? send(url, accept, signal, fresh) : r;
  };
  // The app checks on every window focus; release answers are reused for a few minutes per token.
  const memo = new Map();
  const cachedGh = async (url, accept) => {
    const key = `${await token()}\n${url}`;
    const hit = memo.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return new Response(hit.text, { status: hit.status });
    const r = await gh(url, accept);
    if (!r.ok && r.status !== 404) return r;
    const text = await r.text();
    for (const [k, v] of memo) if (Date.now() - v.at >= CACHE_MS) memo.delete(k);
    memo.set(key, { at: Date.now(), status: r.status, text });
    return new Response(text, { status: r.status });
  };
  const fetchLatest = () => cachedGh(`https://api.github.com/repos/${REPO()}/releases/latest`, "application/vnd.github+json");
  const latest = async () => {
    const r = await fetchLatest();
    if (r.status === 404 || (!r.ok && !(await token()))) return null;
    if (!r.ok) throw new Error(`github ${r.status}`);
    return r.json();
  };
  const end = (res, code, body, type = "text/plain") => { res.writeHead(code, { "content-type": type }); res.end(body); };

  const json = (res, code, obj) => end(res, code, JSON.stringify(obj), "application/json");

  async function notes(res, version, since) {
    const valid = (v) => /^\d+\.\d+\.\d+([-.+][\w.]+)?$/.test(v);
    if (!valid(version) || (since && !valid(since))) return json(res, 400, { error: "invalid version" });
    try {
      if (since) {
        // Every published release after the one the user had, newest first, so a skipped version's notes still show.
        const r = await gh(`https://api.github.com/repos/${REPO()}/releases?per_page=100`, "application/vnd.github+json");
        if (!r.ok) throw new Error(`github ${r.status}`);
        const rels = (await r.json())
          .map((rel) => ({ rel, v: String(rel.tag_name ?? "").replace(/^v/, "") }))
          .filter(({ rel, v }) => !rel.draft && valid(v) && cmp(v, since) > 0 && cmp(v, version) <= 0)
          .sort((a, b) => cmp(b.v, a.v));
        if (rels.length) {
          const top = rels[0].rel;
          const body = (rel) => (rel.body ?? "").trim();
          const markdown = rels.length === 1 ? body(top) : rels.map(({ rel, v }) => `## Canopy ${v}\n\n${body(rel)}`).join("\n\n");
          return json(res, 200, { version, date: top.published_at ? String(top.published_at).slice(0, 10) : null, name: top.name ?? `v${version}`, markdown });
        }
      }
      for (const tag of [`v${version}`, version]) {
        const r = await gh(`https://api.github.com/repos/${REPO()}/releases/tags/${encodeURIComponent(tag)}`, "application/vnd.github+json");
        if (r.status === 404 || (!r.ok && !(await token()))) continue;
        if (!r.ok) throw new Error(`github ${r.status}`);
        const rel = await r.json();
        return json(res, 200, { version, date: rel.published_at ? String(rel.published_at).slice(0, 10) : null, name: rel.name ?? tag, markdown: rel.body ?? "" });
      }
      return json(res, 404, { error: "no release notes for that version" });
    } catch (err) {
      return json(res, 502, { error: err.message });
    }
  }

  async function status() {
    missedAt = 0;
    try {
      const r = await fetchLatest();
      const signedIn = !!(await token());
      if (r.ok) return (await r.json()).assets?.some((a) => a.name === "latest.json") ? "ok" : "no-release";
      // A public repo with no release also answers 404; only a repo hidden from us needs a sign-in.
      if (r.status === 404) return signedIn || (await gh(`https://api.github.com/repos/${REPO()}`, "application/vnd.github+json")).ok ? "no-release" : "needs-sign-in";
      return r.status === 401 ? "needs-sign-in" : "error";
    } catch { return "error"; }
  }

  async function handle(req, res, pathname) {
    if (pathname === "/api/shell-update/status") return json(res, 200, { state: await status(), connector: "github" });
    const m = /^\/api\/shell-update\/notes\/([^/]+)(?:\/since\/([^/]+))?$/.exec(pathname);
    if (m) return notes(res, decodeURIComponent(m[1]), m[2] && decodeURIComponent(m[2]));
    try {
      const rel = await latest();
      if (pathname === "/api/shell-update/latest.json") {
        const meta = rel?.assets?.find((a) => a.name === "latest.json");
        if (!meta) { res.writeHead(204); return res.end(); }
        const r = await cachedGh(meta.url, "application/octet-stream");
        if (!r.ok) throw new Error(`github ${r.status}`);
        const doc = await r.json();
        const origin = `http://${req.headers.host}`;
        for (const p of Object.values(doc.platforms ?? {})) {
          const name = String(p.url).split("/").pop();
          p.url = `${origin}/api/shell-update/asset/${encodeURIComponent(name)}`;
        }
        return end(res, 200, JSON.stringify(doc), "application/json");
      }
      const name = decodeURIComponent(pathname.slice("/api/shell-update/asset/".length));
      const meta = rel?.assets?.find((a) => a.name === name);
      if (!meta) return end(res, 404, "unknown asset");
      // The timeout covers waiting for headers; the body runs as long as the client keeps reading, and a client disconnect aborts it.
      const ac = new AbortController();
      res.on?.("close", () => { if (!res.writableFinished) ac.abort(); });
      const timer = setTimeout(() => ac.abort(), fetchTimeoutMs);
      let r;
      try { r = await gh(meta.url, "application/octet-stream", ac.signal); } finally { clearTimeout(timer); }
      if (!r.ok || !r.body) throw new Error(`github ${r.status}`);
      res.writeHead(200, { "content-type": "application/octet-stream" });
      Readable.fromWeb(r.body).on("error", () => res.destroy()).pipe(res);
    } catch (err) {
      end(res, 502, err.message);
    }
  }
  return { handle };
}
