import { cliCommand } from "./codexAdapter.mjs";
import { claudeJsonPath } from "./homes.mjs";
import { platform, killTree } from "./platform.mjs";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fail } from "./http.mjs";

const ACTIONS = ["enable", "disable", "install", "uninstall", "update"];
// A server URL can carry a key in its query or a user and password before the host; neither is shown.
const shownUrl = (url) => url.split("?")[0].replace(/^([a-z][\w+.-]*:\/\/)[^/#]*@/i, "$1");

// Secret-looking stdio args are masked in the list: the value of a --token/--api-key style flag, and bare known key formats.
const SECRET_FLAG = /^(-{1,2}[\w-]*(?:token|key|secret|password|auth)[\w-]*)(=|$)/i;
const SECRET_VALUE = /^(sk-|ghp_|gho_|github_pat_|xox[a-z]-|AKIA)/;
export const MASK = "***";
export function maskArgs(args) {
  let after = false;
  return args.map((a) => {
    if (typeof a !== "string") { after = false; return a; }
    if (after) { after = false; if (!a.startsWith("-")) return MASK; }
    const m = SECRET_FLAG.exec(a);
    if (m) { if (m[2]) return `${m[1]}=${MASK}`; after = true; return a; }
    return SECRET_VALUE.test(a) ? MASK : a;
  });
}

function defaultRun(args) {
  return new Promise((resolve) => {
    const [cmd, ...pre] = cliCommand("claude");
    let child;
    try {
      const [file, argv, extra] = platform.runCommand(cmd, [...pre, ...args]);
      child = spawn(file, argv, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"], ...extra });
    } catch (e) { resolve({ code: 1, stdout: "", stderr: e.message }); return; }
    let stdout = "", stderr = "";
    const timer = setTimeout(() => killTree(child), 60_000);
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("error", (e) => { clearTimeout(timer); resolve({ code: 1, stdout, stderr: e.message }); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code: code ?? 1, stdout, stderr }); });
  });
}

export function createClaudeConfig({
  run = defaultRun,
  claudeJson = claudeJsonPath(),
  backupDir = path.join(os.homedir(), "Backups-local", "canopy-config"),
} = {}) {
  let cache = null;

  async function plugins() {
    if (cache && Date.now() - cache.at < 60_000) return cache.value;
    const r = await run(["plugin", "list", "--json", "--available"]);
    if (r.code !== 0) throw fail(500, r.stderr.trim() || "plugin list failed");
    let d;
    try { d = JSON.parse(r.stdout); } catch { throw fail(500, "plugin list returned bad JSON"); }
    const avail = new Map((d.available ?? []).map((p) => [p.pluginId, p]));
    const installed = (d.installed ?? []).map((p) => {
      const a = avail.get(p.id);
      const [name, marketplace = ""] = p.id.split("@");
      return { id: p.id, name: a?.name ?? name, marketplace: a?.marketplaceName ?? marketplace, version: p.version ?? "", enabled: !!p.enabled, description: a?.description ?? "" };
    });
    const have = new Set(installed.map((p) => p.id));
    const available = (d.available ?? []).filter((p) => !have.has(p.pluginId)).map((p) => ({
      id: p.pluginId, name: p.name, marketplace: p.marketplaceName ?? "", description: p.description ?? "",
      ...(p.installCount !== undefined ? { installs: p.installCount } : {}),
    }));
    const value = { installed, available };
    cache = { at: Date.now(), value };
    return value;
  }

  async function pluginAction(id, action) {
    if (typeof id !== "string" || !/^\w[\w.-]*@[\w.-]+$/.test(id)) throw fail(400, "bad plugin id");
    if (!ACTIONS.includes(action)) throw fail(400, "bad action");
    cache = null;
    const r = await run(["plugin", action, id, "-s", "user"]);
    cache = null;
    if (r.code !== 0) throw fail(400, r.stderr.trim() || r.stdout.trim() || `plugin ${action} failed`);
    return plugins();
  }

  function mcp() {
    let d = {};
    try { d = JSON.parse(fs.readFileSync(claudeJson, "utf8")); } catch { /* missing file means no servers */ }
    return Object.entries(d.mcpServers ?? {}).map(([name, c]) => {
      const type = c.type === "http" || c.type === "sse" ? c.type : c.url ? "http" : "stdio";
      return type === "stdio"
        ? { name, type, command: c.command ?? "", args: Array.isArray(c.args) ? maskArgs(c.args) : [] }
        : { name, type, url: shownUrl(c.url ?? ""), args: [] };
    });
  }

  function backup() {
    if (!fs.existsSync(claudeJson)) return;
    const dir = path.join(backupDir, new Date().toISOString().replace(/[:.]/g, "-"));
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(claudeJson, path.join(dir, ".claude.json"));
  }

  async function mcpAdd(name, config) {
    if (typeof name !== "string" || !/^\w[\w-]*$/.test(name)) throw fail(400, "bad server name");
    if (!config || typeof config !== "object" || Array.isArray(config) || (!config.command && !config.url)) throw fail(400, "config needs command or url");
    backup();
    const r = await run(["mcp", "add-json", "-s", "user", name, JSON.stringify(config)]);
    if (r.code !== 0) throw fail(400, r.stderr.trim() || r.stdout.trim() || "mcp add failed");
    return mcp();
  }

  // Any name the list shows can be removed; it goes to the CLI as one argument, never through a shell.
  async function mcpRemove(name) {
    if (typeof name !== "string" || !name || name.startsWith("-") || /[\x00-\x1f]/.test(name)) throw fail(400, "bad server name");
    backup();
    const r = await run(["mcp", "remove", "-s", "user", name]);
    if (r.code !== 0) throw fail(400, r.stderr.trim() || r.stdout.trim() || "mcp remove failed");
    return mcp();
  }

  return { plugins, pluginAction, mcp, mcpAdd, mcpRemove };
}
