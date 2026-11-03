// Connector registry and HTTP handler. A connector is a folder with index.mjs that default-exports the shape checked in validate().
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { platform as realPlatform } from "../platform.mjs";
import { defaultCtx, runCommand, cliAuth } from "./cli.mjs";
import { keychain } from "./keychain.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STATUS_TTL = 30_000;
const AUTHS = ["cli-login", "token", "oauth"];

export function validate(c) {
  if (!c || typeof c !== "object") return "not an object";
  for (const k of ["id", "name", "icon", "group"]) if (typeof c[k] !== "string" || !c[k]) return `${k} must be a string`;
  if (!/^[a-z0-9][a-z0-9-]*$/.test(c.id)) return "id must be lowercase letters, digits and dashes";
  if (!AUTHS.includes(c.auth)) return "auth must be cli-login, token or oauth";
  if (!Array.isArray(c.fields) || c.fields.some((f) => !f || typeof f.key !== "string" || typeof f.label !== "string" || !["text", "secret"].includes(f.type))) return "fields are malformed";
  for (const fn of ["status", "signIn", "signOut"]) if (typeof c[fn] !== "function") return `${fn} must be a function`;
  if (!c.actions || typeof c.actions !== "object") return "actions must be an object";
  for (const [n, a] of Object.entries(c.actions)) {
    if (!a || !["read", "write"].includes(a.kind) || typeof a.label !== "string" || typeof a.run !== "function") return `action ${n} is malformed`;
  }
  return null;
}

export function createConnectors({ dirs = [HERE], extraDir, platform = realPlatform, run = runCommand, auth = cliAuth, secrets = keychain, exists = fs.existsSync, openUrl } = {}) {
  const all = extraDir ? [...dirs, extraDir] : dirs;
  const connectors = new Map();
  const errors = [];
  const cache = new Map();
  const pending = new Map();
  const failed = new Map();

  const ctxFor = (id) => defaultCtx({
    platform, run, auth, exists, ...(openUrl && { openUrl }),
    progress: (prompt) => { const e = pending.get(id); if (e) e.prompt = prompt; },
    secrets: {
      get: (key) => secrets.get("canopy", `${id}/${key}`),
      set: (key, value) => secrets.set("canopy", `${id}/${key}`, value),
      remove: (key) => secrets.remove("canopy", `${id}/${key}`),
    },
  });

  const loaded = (async () => {
    for (const dir of all) {
      let entries;
      try { entries = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()); } catch { continue; }
      for (const e of entries) {
        const file = path.join(dir, e.name, "index.mjs");
        if (!fs.existsSync(file)) continue;
        try {
          const c = (await import(pathToFileURL(file).href)).default;
          const bad = validate(c);
          if (bad) errors.push({ id: e.name, error: bad });
          else if (connectors.has(c.id)) errors.push({ id: c.id, error: "duplicate id" });
          else connectors.set(c.id, c);
        } catch (err) { errors.push({ id: e.name, error: String(err.message).slice(0, 240) }); }
      }
    }
  })();

  async function rawStatus(c) {
    try {
      const s = await c.status(ctxFor(c.id));
      return { installed: !!s.installed, signedIn: !!s.signedIn, detail: String(s.detail ?? ""), ...(s.failed ? { failed: true } : {}) };
    } catch (err) { return { installed: false, signedIn: false, detail: String(err.message).slice(0, 240), failed: true }; }
  }

  // CLI status checks take seconds on Windows. Concurrent callers share one check, and an
  // expired entry is served at once while a fresh check runs behind it.
  function statusOf(c, refresh) {
    const hit = cache.get(c.id);
    if (hit?.running) return hit.running;
    if (!refresh && hit && Date.now() - hit.at < STATUS_TTL) return Promise.resolve(hit.value);
    // A failed check (timeout, crash) is shown but not trusted: the next request checks again.
    const running = rawStatus(c).then(({ failed, ...value }) => { cache.set(c.id, { at: failed ? 0 : Date.now(), value }); return value; });
    cache.set(c.id, { ...hit, running });
    return !refresh && hit && "value" in hit ? Promise.resolve(hit.value) : running;
  }

  async function view(c, refresh) {
    const s = await statusOf(c, refresh);
    return {
      id: c.id, name: c.name, icon: c.icon, group: c.group, auth: c.auth, fields: c.fields,
      status: { ...s, pending: pending.has(c.id), prompt: pending.get(c.id)?.prompt ?? null, error: failed.get(c.id) ?? null },
      actions: Object.entries(c.actions).map(([name, a]) => ({ name, kind: a.kind, label: a.label })),
    };
  }

  const list = async (refresh = false) => { await loaded; return Promise.all([...connectors.values()].map((c) => view(c, refresh))); };

  // Runs in the background; a CLI login can take minutes.
  function startBackground(c, op, fn) {
    if (pending.has(c.id)) return false;
    failed.delete(c.id);
    const p = Promise.resolve().then(fn).catch((err) => { failed.set(c.id, String(err.message).slice(0, 240)); })
      .finally(() => { pending.delete(c.id); cache.delete(c.id); });
    pending.set(c.id, { op, p });
    return true;
  }

  const signIn = (id, input = {}) => {
    const c = connectors.get(id);
    return startBackground(c, "signin", () => c.signIn(ctxFor(id), input));
  };

  async function signOut(id) {
    const c = connectors.get(id);
    failed.delete(id);
    await c.signOut(ctxFor(id));
    cache.delete(id);
    return { ok: true };
  }

  async function action(id, name, body = {}) {
    const c = connectors.get(id);
    const a = Object.hasOwn(c.actions, name) ? c.actions[name] : null;
    if (!a) throw Object.assign(new Error("unknown action"), { status: 404 });
    const { confirm, ...args } = body;
    if (a.kind === "write" && confirm !== true) throw Object.assign(new Error("write action needs confirm:true"), { status: 400 });
    return a.run(ctxFor(id), args);
  }

  // Returns true when the request belongs to /api/connectors, false otherwise.
  function handle(req, res, url, { json, readBody }) {
    const u = typeof url === "string" ? new URL(url, "http://x") : url;
    const m = /^\/api\/connectors(?:\/([^/]+)(?:\/(signin|signout|actions\/([^/]+)))?)?$/.exec(u.pathname);
    if (!m) return false;
    const fail = (err) => json(res, err.status ?? 500, { error: err.message });
    const run1 = (fn) => Promise.resolve().then(fn).catch(fail);

    if (!m[1]) {
      if (req.method !== "GET") { json(res, 405, { error: "method not allowed" }); return true; }
      run1(async () => json(res, 200, await list(u.searchParams.get("refresh") === "1")));
      return true;
    }
    if (req.method !== "POST" || !m[2]) { json(res, 405, { error: "method not allowed" }); return true; }
    let id, name;
    try { id = decodeURIComponent(m[1]); name = m[3] && decodeURIComponent(m[3]); } catch { json(res, 400, { error: "bad id" }); return true; }
    run1(async () => {
      await loaded;
      if (!connectors.has(id)) return json(res, 404, { error: "unknown connector" });
      readBody(req, res, (body) => run1(async () => {
        if (m[2] === "signin") {
          if (!signIn(id, body)) return json(res, 409, { error: "sign-in already running" });
          return json(res, 202, { pending: true });
        }
        if (m[2] === "signout") return json(res, 200, await signOut(id));
        return json(res, 200, await action(id, name, body));
      }));
    });
    return true;
  }

  return { list, signIn, signOut, action, handle, errors, loaded, connectors, pending: (id) => pending.get(id)?.p };
}

let shared;
// Convenience for server.mjs: handleConnectors(req, res, url, { json, readBody }) using one lazily created registry.
export function handleConnectors(req, res, url, helpers, options) {
  shared ??= createConnectors(options);
  return shared.handle(req, res, url, helpers);
}
