import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const URL_USAGE = "https://api.anthropic.com/api/oauth/usage";
const FLOOR_MS = 10_000;

const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, "")); } catch { return null; } };
const configDir = () => process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");

const window = (w) => {
  if (!w || typeof w.utilization !== "number") return null;
  const at = typeof w.resets_at === "string" ? Date.parse(w.resets_at) : Number(w.resets_at);
  return { usedPercent: w.utilization, resetsAt: Number.isFinite(at) ? at : null };
};

export function createLimits({
  fetch = globalThis.fetch,
  credsPath = path.join(configDir(), ".credentials.json"),
  claudeJsonPath = path.join(os.homedir(), ".claude.json"),
  now = Date.now,
  ttlMs = 300_000,
} = {}) {
  let cached = null;
  let cachedAt = 0;
  let inflight = null;

  const result = (status, extra = {}) => ({ status, plan: null, account: null, session: null, weekly: null, updatedAt: now(), ...extra });

  async function load() {
    const creds = readJson(credsPath);
    const oauth = creds?.claudeAiOauth ?? creds;
    const token = typeof oauth?.accessToken === "string" ? oauth.accessToken.trim() : "";
    if (!token) return result("signed-out");
    const account = readJson(claudeJsonPath)?.oauthAccount?.emailAddress ?? null;
    const plan = typeof oauth.subscriptionType === "string" ? oauth.subscriptionType.toLowerCase() : null;
    const base = { account: typeof account === "string" ? account : null, plan };
    const expiresAt = Number(oauth.expiresAt);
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
    async get({ refresh = false } = {}) {
      if (inflight) return inflight;
      const age = now() - cachedAt;
      if (cached && (refresh ? age < FLOOR_MS : age < ttlMs)) return cached;
      // A failed or rate-limited read keeps the last good numbers; their updatedAt shows how old they are.
      inflight = load().then((r) => { if (!(cached?.status === "ok" && (r.status === "failed" || r.status === "rate-limited"))) cached = r; cachedAt = now(); return cached; }).finally(() => { inflight = null; });
      return inflight;
    },
  };
}
