// Connector registry and HTTP handler. A connector is a folder with index.mjs that default-exports the shape checked in validate().
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { platform as realPlatform } from "../platform.mjs";
import { defaultCtx, runCommand, cliAuth } from "./cli.mjs";
import { keychain } from "./keychain.mjs";
import { accounts as sharedAccounts } from "../accounts.mjs";
import { createSeenStore } from "./seen.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STATUS_TTL = 30_000;
const AUTHS = ["cli-login", "token", "oauth"];

export function validate(c) {
  if (!c || typeof c !== "object") return "not an object";
  for (const k of ["id", "name", "icon", "group"]) if (typeof c[k] !== "string" || !c[k]) return `${k} must be a string`;
  if (!/^[a-z0-9][a-z0-9-]*$/.test(c.id)) return "id must be lowercase letters, digits and dashes";
  if (!AUTHS.includes(c.auth)) return "auth must be cli-login, token or oauth";
  if (!Array.isArray(c.fields) || c.fields.some((f) => !f || typeof f.key !== "string" || typeof f.label !== "string" || !["text", "secret"].includes(f.type))) return "fields are malformed";
  // adminFields: the integrations.<id> settings an OAuth connector reads, filled in once by an admin when status reports configured:false.
  if (c.adminFields !== undefined && (!Array.isArray(c.adminFields) || c.adminFields.some((f) => !f || typeof f.key !== "string" || !f.key || typeof f.label !== "string" || !["text", "secret", "number"].includes(f.type) || (f.required !== undefined && typeof f.required !== "boolean")))) return "adminFields are malformed";
  for (const fn of ["status", "signIn", "signOut"]) if (typeof c[fn] !== "function") return `${fn} must be a function`;
  if (c.env !== undefined && (!c.env || typeof c.env !== "object" || Object.values(c.env).some((k) => typeof k !== "string"))) return "env must map variable names to secret keys";
  if (!c.actions || typeof c.actions !== "object") return "actions must be an object";
  for (const [n, a] of Object.entries(c.actions)) {
    if (!a || !["read", "write"].includes(a.kind) || typeof a.label !== "string" || typeof a.run !== "function") return `action ${n} is malformed`;
  }
  const has = (n) => typeof n === "string" && Object.hasOwn(c.actions, n);
  if (c.inbox !== undefined && (!c.inbox || !has(c.inbox.action) || typeof c.inbox.label !== "string")) return "inbox must name an existing action and a label";
  if (c.details !== undefined && !has(c.details)) return "details must name an existing action";
  if (c.events !== undefined && (!c.events || typeof c.events !== "object" || Object.entries(c.events).some(([n, e]) => !n || !e || !has(e.action) || typeof e.label !== "string"))) return "events must map names to { label, action } of an existing action";
  return null;
}

export function createConnectors({ dirs = [HERE], extraDir, platform = realPlatform, run = runCommand, auth = cliAuth, secrets = keychain, exists = fs.existsSync, openUrl, integrations = () => ({}), accounts = sharedAccounts() } = {}) {
  const seen = createSeenStore({ file: path.join(platform.dataRoot, "inbox-seen.json") });
  const all = extraDir ? [...dirs, extraDir] : dirs;
  const connectors = new Map();
  const errors = [];
  const cache = new Map();
  const pending = new Map();
  const failed = new Map();
  // Secrets a connector hands to chats as env vars (its `env` map), by slot, read at load, on status checks and after each sign-in or out.
  const envVals = new Map();
  const envSeq = new Map();

  // A perDevice connector keeps one sign-in per device: "local" for this PC, else the id server.mjs gives each other browser.
  const slotOf = (c, acct, device) => (c.perDevice && device && device !== "local" ? `${acct}@${device}` : acct);

  // Pending, failed and cached state are keyed by slot: the account id, plus @device for perDevice connectors.
  const ctxFor = (id, acct = id) => { const sec = connectors.get(id)?.perDevice ? acct : id; return defaultCtx({
    platform, exists, ...(openUrl && { openUrl }), slot: sec, config: integrations()?.[id] ?? {},
    run: (f, a, o = {}) => run(f, a, { ...o, env: accounts.env(acct) }),
    auth: (f, a, ms, o = {}) => auth(f, a, ms, { ...o, env: accounts.env(acct) }),
    progress: (prompt) => { const e = pending.get(acct); if (e) e.prompt = prompt; },
    secrets: {
      get: (key) => secrets.get("canopy", `${sec}/${key}`),
      set: (key, value) => secrets.set("canopy", `${sec}/${key}`, value),
      remove: (key) => secrets.remove("canopy", `${sec}/${key}`),
    },
  }); };

  const imported = (async () => {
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
  // Secret reads can take seconds (keychain); they finish behind `imported`.
  const loaded = imported.then(() => Promise.all([...connectors.values()].map((c) => syncEnv(c, c.id))));

  async function syncEnv(c, slot) {
    if (!c.env) return;
    const seq = (envSeq.get(slot) ?? 0) + 1;
    envSeq.set(slot, seq);
    const prev = envVals.get(slot) ?? {};
    const vals = {};
    for (const [name, key] of Object.entries(c.env)) {
      let v;
      try { v = await secrets.get("canopy", `${c.perDevice ? slot : c.id}/${key}`); } catch { v = prev[name]; }
      if (v) vals[name] = v;
    }
    if (envSeq.get(slot) === seq) envVals.set(slot, vals);
  }

  async function rawStatus(c, acct) {
    try {
      const s = await c.status(ctxFor(c.id, acct));
      syncEnv(c, acct).catch(() => {});
      return { installed: !!s.installed, signedIn: !!s.signedIn, detail: String(s.detail ?? ""), ...(s.configured === false && { configured: false }), ...(s.failed ? { failed: true } : {}) };
    } catch (err) { return { installed: false, signedIn: false, detail: String(err.message).slice(0, 240), failed: true }; }
  }

  // CLI status checks take seconds on Windows. Concurrent callers share one check, and an
  // expired entry is served at once while a fresh check runs behind it.
  function statusOf(c, refresh, acct = c.id) {
    const hit = cache.get(acct);
    if (hit?.running) return hit.running;
    if (!refresh && hit && Date.now() - hit.at < STATUS_TTL) return Promise.resolve(hit.value);
    // A failed check (timeout, crash) is shown but not trusted: the next request checks again.
    const running = rawStatus(c, acct).then(({ failed, ...value }) => { if (cache.get(acct)?.running === running) cache.set(acct, { at: failed ? 0 : Date.now(), value }); return value; });
    cache.set(acct, { ...hit, running });
    return !refresh && hit && "value" in hit ? Promise.resolve(hit.value) : running;
  }

  const statusView = async (c, refresh, acct) => {
    const s = await statusOf(c, refresh, acct);
    return { ...s, pending: pending.has(acct), prompt: pending.get(acct)?.prompt ?? null, error: failed.get(acct) ?? null };
  };

  async function view(c, refresh, device) {
    const accts = await Promise.all(accounts.list(c.id).map(async (a) => ({ ...a, status: await statusView(c, refresh, slotOf(c, a.id, device)) })));
    return {
      id: c.id, name: c.name, icon: c.icon, group: c.group, auth: c.auth, fields: c.fields, ...(c.adminFields && { adminFields: c.adminFields }),
      status: accts[0].status, accounts: accts, multiAccount: accounts.multi(c.id), ...(c.perDevice && { perDevice: true }),
      actions: Object.entries(c.actions).map(([name, a]) => ({ name, kind: a.kind, label: a.label })),
      ...(c.inbox && { inbox: c.inbox }), ...(c.details && { details: c.details }),
      ...(c.events && { events: Object.entries(c.events).map(([name, e]) => ({ name, label: e.label })) }),
    };
  }

  const list = async (refresh = false, device) => { await imported; return Promise.all([...connectors.values()].map((c) => view(c, refresh, device))); };

  // Runs in the background; a CLI login can take minutes.
  function startBackground(acct, op, fn) {
    if (pending.has(acct)) return false;
    failed.delete(acct);
    const p = Promise.resolve().then(fn).catch((err) => { failed.set(acct, String(err.message).slice(0, 240)); })
      .finally(() => { pending.delete(acct); cache.delete(acct); });
    pending.set(acct, { op, p });
    return true;
  }

  const accountOf = (id, acct) => {
    if (acct === undefined || acct === null || acct === id) return id;
    if (accounts.connectorOf(acct) !== id) throw Object.assign(new Error("unknown account"), { status: 404 });
    return acct;
  };

  const signIn = (id, { account, ...input } = {}, device) => {
    const c = connectors.get(id), acct = slotOf(c, accountOf(id, account), device);
    return startBackground(acct, "signin", async () => { await c.signIn(ctxFor(id, acct), input); await syncEnv(c, acct); });
  };

  async function signOut(id, account, device) {
    const c = connectors.get(id), acct = slotOf(c, accountOf(id, account), device);
    failed.delete(acct);
    await c.signOut(ctxFor(id, acct));
    await syncEnv(c, acct);
    cache.delete(acct);
    return { ok: true };
  }

  async function removeAccount(id, account) {
    const acct = accountOf(id, account);
    if (acct === id) throw Object.assign(new Error("The default account cannot be removed."), { status: 400 });
    await signOut(id, acct).catch(() => {});
    accounts.remove(acct);
    return { ok: true };
  }

  async function action(id, name, body = {}, device) {
    const c = connectors.get(id);
    const a = Object.hasOwn(c.actions, name) ? c.actions[name] : null;
    if (!a) throw Object.assign(new Error("unknown action"), { status: 404 });
    const { confirm, ...args } = body;
    if (a.kind === "write" && confirm !== true) throw Object.assign(new Error("write action needs confirm:true"), { status: 400 });
    return a.run(ctxFor(id, slotOf(c, id, device)), args);
  }

  // Env for a chat a device starts. Another device never inherits this PC's own value: a name it has no key for is unset.
  const env = (device = "local") => Object.assign({}, ...[...connectors.values()].filter((c) => c.env).map((c) => {
    const vals = envVals.get(slotOf(c, c.id, device)) ?? {};
    return c.perDevice && device !== "local" ? Object.fromEntries(Object.keys(c.env).map((n) => [n, vals[n]])) : vals;
  }));

  // Every variable name a connector can hand to a chat, whether or not a key is saved.
  const envNames = () => [...connectors.values()].flatMap((c) => Object.keys(c.env ?? {}));

  // A perDevice slot loads on that device's status or sign-in. A chat the device starts first waits for its secrets here.
  async function ready(device = "local") {
    await loaded;
    await Promise.all([...connectors.values()].filter((c) => c.env && c.perDevice && !envVals.has(slotOf(c, c.id, device)))
      .map((c) => syncEnv(c, slotOf(c, c.id, device))));
  }

  function handle(req, res, url, { json, readBody, device, local }) {
    const u = typeof url === "string" ? new URL(url, "http://x") : url;
    const m = /^\/api\/connectors(?:\/([^/]+)(?:\/(signin|signout|accounts(?:\/([^/]+))?|actions\/([^/]+)))?)?$/.exec(u.pathname);
    const fail = (err) => json(res, err.status ?? 500, { error: err.message });
    const run1 = (fn) => Promise.resolve().then(fn).catch(fail);
    if (u.pathname === "/api/connectors/inbox-seen") {
      if (req.method === "GET") run1(() => json(res, 200, seen.get()));
      else if (req.method === "POST") readBody(req, res, (body) => run1(() => json(res, 200, seen.update(body))));
      else json(res, 405, { error: "method not allowed" });
      return true;
    }
    if (!m) return false;

    if (!m[1]) {
      if (req.method !== "GET") { json(res, 405, { error: "method not allowed" }); return true; }
      run1(async () => json(res, 200, await list(u.searchParams.get("refresh") === "1", device)));
      return true;
    }
    const verb = m[2]?.startsWith("accounts") ? "accounts" : m[2];
    // PATCH renames and DELETE removes one account; everything else is POST.
    const allowed = verb === "accounts" && m[3] ? ["PATCH", "DELETE"] : ["POST"];
    if (!verb || !allowed.includes(req.method)) { json(res, 405, { error: "method not allowed" }); return true; }
    let id, acct, name;
    try { id = decodeURIComponent(m[1]); acct = m[3] && decodeURIComponent(m[3]); name = m[4] && decodeURIComponent(m[4]); } catch { json(res, 400, { error: "bad id" }); return true; }
    run1(async () => {
      await loaded;
      if (!connectors.has(id)) return json(res, 404, { error: "unknown connector" });
      if (name && connectors.get(id).actions?.[name]?.localOnly && local !== true) return json(res, 403, { error: "This action runs only on the PC that runs Canopy." });
      readBody(req, res, (body) => run1(async () => {
        if (verb === "signin") {
          if (!signIn(id, body, device)) return json(res, 409, { error: "sign-in already running" });
          return json(res, 202, { pending: true });
        }
        if (verb === "signout") return json(res, 200, await signOut(id, body.account, device));
        if (verb === "accounts" && !acct) return json(res, 201, accounts.add(id, body.name));
        if (verb === "accounts" && req.method === "PATCH") { accounts.rename(accountOf(id, acct), body.name); return json(res, 200, { ok: true }); }
        if (verb === "accounts") return json(res, 200, await removeAccount(id, acct));
        return json(res, 200, await action(id, name, body, device));
      }));
    });
    return true;
  }

  // { connectorId: { eventName: actionName } } for connectors loaded so far; automations validates generic triggers against it.
  const events = () => Object.fromEntries([...connectors.values()].filter((c) => c.events).map((c) => [c.id, Object.fromEntries(Object.entries(c.events).map(([n, e]) => [n, e.action]))]));

  return { events, list, signIn, signOut, action, handle, errors, loaded, connectors, env, envNames, ready, pending: (id) => pending.get(id)?.p };
}

let shared;
// One lazily created registry for server.mjs.
export const sharedConnectors = (options) => (shared ??= createConnectors(options));
export const handleConnectors = (req, res, url, helpers, options) => sharedConnectors(options).handle(req, res, url, helpers);
