// Serves Tauri shell updates from the private GitHub release, using this machine's token, so clients never need one.
import { execFile } from "node:child_process";
import { Readable } from "node:stream";

const REPO = () => process.env.CANOPY_UPDATE_REPO || "joshuahillard/agent-watch";

// Services started at login (launchd on macOS) get a short PATH without Homebrew, so try the usual gh locations too.
const GH_PATHS = ["gh", "/opt/homebrew/bin/gh", "/usr/local/bin/gh", "/home/linuxbrew/.linuxbrew/bin/gh"];

function ghToken(paths = GH_PATHS) {
  const tryAt = (i) => new Promise((resolve) => {
    if (i >= paths.length) return resolve("");
    execFile(paths[i], ["auth", "token"], { windowsHide: true, timeout: 10_000 }, (err, out) => {
      const t = err ? "" : String(out).trim();
      resolve(t || tryAt(i + 1));
    });
  });
  return tryAt(0);
}

export function createShellUpdate({ fetchImpl = fetch, getToken = async () => process.env.GH_TOKEN || process.env.GITHUB_TOKEN || ghToken() } = {}) {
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
  const gh = async (url, accept) => {
    const t = await token();
    return fetchImpl(url, { headers: { ...(t ? { Authorization: `Bearer ${t}` } : {}), Accept: accept, "User-Agent": "canopy" } });
  };
  const latest = async () => {
    const r = await gh(`https://api.github.com/repos/${REPO()}/releases/latest`, "application/vnd.github+json");
    if (r.status === 404 || (!r.ok && !(await token()))) return null;
    if (!r.ok) throw new Error(`github ${r.status}`);
    return r.json();
  };
  const end = (res, code, body, type = "text/plain") => { res.writeHead(code, { "content-type": type }); res.end(body); };

  const json = (res, code, obj) => end(res, code, JSON.stringify(obj), "application/json");

  async function notes(res, version) {
    if (!/^\d+\.\d+\.\d+([-.+][\w.]+)?$/.test(version)) return json(res, 400, { error: "invalid version" });
    try {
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

  async function handle(req, res, pathname) {
    const m = /^\/api\/shell-update\/notes\/([^/]+)$/.exec(pathname);
    if (m) return notes(res, decodeURIComponent(m[1]));
    try {
      const rel = await latest();
      if (pathname === "/api/shell-update/latest.json") {
        const meta = rel?.assets?.find((a) => a.name === "latest.json");
        if (!meta) { res.writeHead(204); return res.end(); }
        const r = await gh(meta.url, "application/octet-stream");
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
      const r = await gh(meta.url, "application/octet-stream");
      if (!r.ok || !r.body) throw new Error(`github ${r.status}`);
      res.writeHead(200, { "content-type": "application/octet-stream" });
      Readable.fromWeb(r.body).on("error", () => res.destroy()).pipe(res);
    } catch (err) {
      end(res, 502, err.message);
    }
  }
  return { handle };
}
