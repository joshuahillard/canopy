import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { claudeJsonPath as defaultClaudeJson } from "./homes.mjs";
import { accounts } from "./accounts.mjs";
import { platform } from "./platform.mjs";

const URL_USAGE = "https://api.anthropic.com/api/oauth/usage";
const FLOOR_MS = 10_000;

const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, "")); } catch { return null; } };
const configDir = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
// Claude Code on a Mac keeps its sign-in in the login Keychain instead of .credentials.json.
const macKeychain = (service = "Claude Code-credentials") => {
  if (!platform.mac) return null;
  try { return JSON.parse(execFileSync("security", ["find-generic-password", "-s", service, "-w"], { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] })); } catch { return null; }
};

const window = (w) => {
  if (!w || typeof w.utilization !== "number") return null;
  const at = w.resets_at == null ? NaN : typeof w.resets_at === "string" ? Date.parse(w.resets_at) : Number(w.resets_at);
  return { usedPercent: w.utilization, resetsAt: Number.isFinite(at) ? at : null };
};

const TAIL_BYTES = 200_000;
const newestFirst = (names) => names.sort().reverse();
const list = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } };

// Newest rollout files first (sessions/YYYY/MM/DD/rollout-*.jsonl); the last rate_limits event in the first file that has one.
function codexRateLimits(home) {
  const root = path.join(home, "sessions");
  let tried = 0;
  for (const y of newestFirst(list(root))) for (const m of newestFirst(list(path.join(root, y)))) for (const d of newestFirst(list(path.join(root, y, m)))) {
    const dir = path.join(root, y, m, d);
    const files = list(dir).filter((f) => /^rollout-.*\.jsonl$/.test(f)).map((f) => ({ f: path.join(dir, f), t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.t - a.t);
    for (const { f } of files) {
      if (++tried > 10) return null;
      const lines = tail(f).split("\n");
      for (let i = lines.length - 1; i >= 0; i--) {
        let ev;
        try { ev = JSON.parse(lines[i]); } catch { continue; }
        const rl = ev?.payload?.rate_limits ?? ev?.payload?.info?.rate_limits;
        if (rl && typeof rl === "object") return { rl, at: Date.parse(ev.timestamp) };
      }
    }
  }
  return null;
}
function tail(file) {
  const fd = fs.openSync(file, "r");
  try {
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, TAIL_BYTES);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    return buf.toString("utf8");
  } finally { fs.closeSync(fd); }
}
const codexWindow = (w, at) => {
  if (!w || typeof w.used_percent !== "number") return null;
  const end = Number.isFinite(w.resets_at) ? w.resets_at * 1000 : at + w.resets_in_seconds * 1000;
  return { usedPercent: w.used_percent, resetsAt: Number.isFinite(end) ? end : null };
};

export function createLimits({
  fetch = globalThis.fetch,
  credsPath = path.join(configDir(), ".credentials.json"),
  claudeJsonPath = defaultClaudeJson(),
  keychain = macKeychain,
  envOf = (id) => accounts().env(id),
  claudeAccounts = () => accounts().list("claude").filter((a) => !a.default).map((a) => a.id),
  codexHome = () => process.env.CODEX_HOME || path.join(os.homedir(), ".codex"),
  now = Date.now,
  ttlMs = 300_000,
} = {}) {
  const states = new Map();
  const result = (status, extra = {}) => ({ status, provider: "claude", auth: null, plan: null, account: null, session: null, weekly: null, updatedAt: now(), ...extra });

  function loadCodex(home) {
    const auth = readJson(path.join(home, "auth.json"));
    if (!auth) return result("signed-out", { provider: "codex" });
    const idToken = auth.tokens?.id_token;
    let claims = {};
    try { claims = JSON.parse(Buffer.from(String(idToken).split(".")[1], "base64url").toString("utf8")); } catch {}
    const base = {
      provider: "codex",
      auth: idToken ? "ChatGPT" : auth.OPENAI_API_KEY ? "API key" : null,
      account: typeof claims.email === "string" ? claims.email : null,
      plan: claims["https://api.openai.com/auth"]?.chatgpt_plan_type ?? null,
    };
    const found = codexRateLimits(home);
    if (!found) return result("unavailable", base);
    return result("ok", { ...base, session: codexWindow(found.rl.primary, found.at), weekly: codexWindow(found.rl.secondary, found.at) });
  }

  async function load(id) {
    let credsFile = credsPath, jsonFile = claudeJsonPath, keychainRead = keychain;
    if (id) {
      let env;
      try { env = envOf(id); } catch { return result("unavailable", { provider: id.startsWith("codex") ? "codex" : "claude" }); }
      if (id.startsWith("codex")) return loadCodex(env.CODEX_HOME ?? codexHome());
      const home = env.CLAUDE_CONFIG_DIR;
      if (home) {
        credsFile = path.join(home, ".credentials.json");
        jsonFile = path.join(home, ".claude.json");
        keychainRead = () => keychain(`Claude Code-credentials-${createHash("sha256").update(home).digest("hex").slice(0, 8)}`);
      }
    }
    const creds = readJson(credsFile) ?? keychainRead();
    const oauth = creds?.claudeAiOauth ?? creds;
    const token = typeof oauth?.accessToken === "string" ? oauth.accessToken.trim() : "";
    if (!token) {
      // No default sign-in: the only login on this machine may belong to one of Canopy's own account folders.
      if (id) return result("signed-out");
      let fallback = null;
      for (const other of claudeAccounts()) {
        const r = await load(other);
        if (r.status === "ok") return r;
        if (r.status !== "signed-out") fallback ??= r;
      }
      return fallback ?? result("signed-out");
    }
    const account = readJson(jsonFile)?.oauthAccount?.emailAddress ?? null;
    const plan = typeof oauth.subscriptionType === "string" ? oauth.subscriptionType.toLowerCase() : null;
    const base = { account: typeof account === "string" ? account : null, plan };
    const expiresAt = oauth.expiresAt == null ? NaN : Number(oauth.expiresAt);
    if (Number.isFinite(expiresAt) && expiresAt <= now()) return result("expired", base);
    try {
      const res = await fetch(URL_USAGE, {
        headers: { Authorization: `Bearer ${token}`, "anthropic-beta": "oauth-2025-04-20", "User-Agent": "claude-code/2.1.0" },
        signal: AbortSignal.timeout(10_000),
      });
      if (res.status === 401) return result("expired", base);
      if (res.status === 403) return result("unavailable", base);
      if (res.status === 429) return result("rate-limited", base);
      if (!res.ok) return result("failed", base);
      const body = await res.json();
      return result("ok", { ...base, session: window(body.five_hour), weekly: window(body.seven_day) });
    } catch {
      return result("failed", base);
    }
  }

  return {
    get size() { return states.size; },
    async get({ refresh = false, account = null } = {}) {
      const key = account || "claude";
      // Only known accounts get a cache entry, so callers cannot grow the map with made-up ids.
      if (account && !states.has(key)) { try { envOf(key); } catch { return result("unavailable", { provider: key.startsWith("codex") ? "codex" : "claude" }); } }
      const st = states.get(key) ?? states.set(key, { cached: null, cachedAt: 0, inflight: null }).get(key);
      if (st.inflight) return st.inflight;
      const age = now() - st.cachedAt;
      if (st.cached && (refresh ? age < FLOOR_MS : age < ttlMs)) return st.cached;
      // A failed or rate-limited read keeps the last good numbers; their updatedAt shows how old they are.
      st.inflight = load(key === "claude" ? null : key).then((r) => { if (!(st.cached?.status === "ok" && (r.status === "failed" || r.status === "rate-limited"))) st.cached = r; st.cachedAt = now(); return st.cached; }).finally(() => { st.inflight = null; });
      return st.inflight;
    },
  };
}
