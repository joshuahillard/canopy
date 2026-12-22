// Cloud agents: Claude Remote Control sessions that run in the background on this machine, so they show on
// claude.ai/code under one fixed login and still reach local files, MCP servers and hooks. Every start reads
// that login's account first and refuses to start on any other account.
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { envVar, platform } from "./platform.mjs";
import { cliCommand } from "./codexAdapter.mjs";
import { fail } from "./http.mjs";
import { readJson, RENAME_RETRY } from "./jsonFile.mjs";

const RUNS_PER_AGENT = 50;
const GUARD = fileURLToPath(new URL("./cloud_write_guard.py", import.meta.url));
// Credentials that would override the login folder's sign-in.
const AUTH_ENV = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"];
// Private files: the login's .claude.json and copies of the MCP and hook settings.
const writePrivate = (file, value) => {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
  for (let i = 0; ; i++) {
    try { fs.renameSync(tmp, file); return; } catch (err) {
      if (i >= 4 || !RENAME_RETRY.has(err.code)) { fs.rmSync(tmp, { force: true }); throw err; }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10 * 2 ** i);
    }
  }
};

export const accountEmail = (configDir) => readJson(path.join(configDir, ".claude.json"), {}).oauthAccount?.emailAddress ?? null;

// On Windows an npm shim resolves to node and its script, since cmd.exe cannot carry a prompt's newlines or quotes.
const claudeCommand = () => platform.win
  ? cliCommand("claude", { win: true, env: { ...process.env, PATH: [process.env.PATH, ...platform.cliDirs("claude").map(path.dirname)].join(";") } })
  : [envVar("CLAUDE") || platform.cliDirs("claude").find((f) => fs.existsSync(f)) || "claude"];

const defaultRun = (args, { env, cwd }) => new Promise((resolve, reject) => {
  const [cmd, ...pre] = claudeCommand();
  const [file, argv, opts] = platform.runCommand(cmd, [...pre, ...args]);
  execFile(file, argv, { ...opts, env, cwd, timeout: 60_000, windowsHide: true, maxBuffer: 8 << 20 }, (err, stdout, stderr) => {
    if (err) reject(Object.assign(new Error(String(stderr || err.message).trim().split("\n")[0] || "claude failed"), { stdout: String(stdout) }));
    else resolve(String(stdout));
  });
});

const TAIL_BYTES = 2 << 20;

/** Last assistant text in the tail of a Claude transcript file, or "" when there is none yet. Reads asynchronously and never more than TAIL_BYTES. */
export async function lastText(file) {
  let lines = [];
  try {
    const fh = await fs.promises.open(file, "r");
    try {
      const { size } = await fh.stat();
      const start = Math.max(0, size - TAIL_BYTES);
      const buf = Buffer.alloc(size - start);
      const { bytesRead } = await fh.read(buf, 0, buf.length, start);
      lines = buf.toString("utf8", 0, bytesRead).trim().split("\n");
      if (start > 0) lines.shift();
    } finally { await fh.close(); }
  } catch { return ""; }
  for (const line of lines.reverse()) {
    let rec;
    try { rec = JSON.parse(line); } catch { continue; }
    if (rec.type !== "assistant") continue;
    const text = (rec.message?.content ?? []).filter((b) => b?.type === "text").map((b) => b.text).join("\n").trim();
    if (text) return text;
  }
  return "";
}

/** Assistant text and tool steps of a Claude transcript file, as Canopy chat events. */
export function transcriptEvents(file) {
  let lines = [];
  try { lines = fs.readFileSync(file, "utf8").split("\n"); } catch { return []; }
  const out = [];
  for (const line of lines) {
    let rec;
    try { rec = JSON.parse(line); } catch { continue; }
    const blocks = Array.isArray(rec.message?.content) ? rec.message.content : [];
    for (const b of blocks) {
      if (rec.type === "assistant" && b?.type === "text" && b.text?.trim()) out.push({ type: "assistant_text", text: b.text.trim() });
      else if (rec.type === "assistant" && b?.type === "tool_use") out.push({ type: "tool_use", id: b.id, name: b.name, input: b.input ?? {} });
      else if (rec.type === "user" && b?.type === "tool_result") out.push({ type: "tool_result", toolUseId: b.tool_use_id, content: typeof b.content === "string" ? b.content : (b.content ?? []).map((c) => c?.text ?? "").join("\n"), isError: !!b.is_error });
    }
  }
  return out;
}

export function createRemoteAgents({ file, overrides = () => ({}), dir = path.join(path.dirname(file), "cloud-agents"), run = defaultRun, home = os.homedir(), now = Date.now } = {}) {
  const cfg = { configDir: null, expectEmail: null, environment: null, rules: [], agents: [], runs: [], ...readJson(file, {}) };
  const save = () => writePrivate(file, cfg);
  const env = () => {
    const e = { ...process.env, CLAUDE_CONFIG_DIR: cfg.configDir };
    for (const k of ["CLAUDECODE", ...AUTH_ENV]) delete e[k];
    return e;
  };

  function account() {
    const email = cfg.configDir ? accountEmail(cfg.configDir) : null;
    const ok = !!cfg.expectEmail && email === cfg.expectEmail;
    return {
      email, expected: cfg.expectEmail, configDir: cfg.configDir, ok,
      error: ok ? null : `Cloud agents start only on ${cfg.expectEmail ?? "the configured account"}. ${cfg.configDir ? `${cfg.configDir} is signed in as ${email ?? "nobody"}.` : "No login folder is set."}`,
    };
  }

  // A background session refuses a folder its login has not trusted; MonoCode's login never ran interactively there.
  function trust(dirs) {
    const f = path.join(cfg.configDir, ".claude.json");
    const j = readJson(f, null);
    if (!j) throw fail(409, `${f} could not be read.`);
    let changed = false;
    for (const real of dirs.map((d) => fs.realpathSync(d))) {
      if (j.projects?.[real]?.hasTrustDialogAccepted) continue;
      j.projects ??= {};
      j.projects[real] = { ...j.projects[real], hasTrustDialogAccepted: true };
      changed = true;
    }
    if (changed) writePrivate(f, j);
  }

  let login = null;
  // `claude auth status` prints JSON on stdout and exits 1 when signed out.
  async function signedIn() {
    if (login && now() - login.at < 60_000) return login.value;
    const out = await run(["auth", "status"], { env: env(), cwd: home }).catch((err) => err.stdout ?? "");
    let value = null;
    try { value = !!JSON.parse(out).loggedIn; } catch { /* unparseable output is unknown */ }
    login = { at: now(), value };
    return value;
  }

  // Standing prompt, MCP servers and hooks from the default login, plus the write guard every cloud agent gets.
  function files(a) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const prompt = path.join(dir, `${a.id}.prompt.md`);
    const parts = [a.soul, ...cfg.rules].map((f) => { try { return fs.readFileSync(f, "utf8").trim(); } catch { throw fail(409, `${a.name}: ${f} could not be read.`); } });
    fs.writeFileSync(prompt, parts.join("\n\n---\n\n") + "\n", { mode: 0o600 });
    const settings = readJson(path.join(home, ".claude", "settings.json"), {});
    // Exit 2 blocks the tool, so a guard whose interpreter cannot start still denies.
    const guard = { hooks: [{ type: "command", command: `${platform.python} ${JSON.stringify(GUARD)} || exit 2`, timeout: 10 }] };
    settings.hooks = { ...settings.hooks, PreToolUse: [...(settings.hooks?.PreToolUse ?? []), guard] };
    delete settings.apiKeyHelper;
    for (const k of AUTH_ENV) delete settings.env?.[k];
    writePrivate(path.join(dir, "settings.json"), settings);
    // Secrets live in env and headers; they are never copied, so a server that needs them stays off.
    const servers = Object.entries(readJson(path.join(home, ".claude.json"), {}).mcpServers ?? {}).filter(([, s]) => !s.env && !s.headers);
    writePrivate(path.join(dir, "mcp.json"), { mcpServers: Object.fromEntries(servers) });
    return { prompt, settings: path.join(dir, "settings.json"), mcp: path.join(dir, "mcp.json") };
  }

  async function start(agentId, { prompt, cwd, automationId = null } = {}) {
    const a = cfg.agents.find((x) => x.id === agentId);
    if (!a) throw fail(404, "No such cloud agent.");
    const acct = account();
    if (!acct.ok) throw fail(409, acct.error);
    // ponytail: self-hosted environments (claude --environment ccpool_...) are a setting only; build the start path when Maven AGI has one.
    if (cfg.environment) throw fail(501, `Cloud agents are set to run in ${cfg.environment}, and Canopy cannot start those yet.`);
    const where = cwd ?? a.cwd;
    const { model = a.model, effort = a.effort } = overrides(agentId);
    if (await signedIn() === false) throw fail(409, "Automation login is signed out. Sign in on the Maven AGI account under Settings > Connections.");
    trust([where, home]);
    const f = files(a);
    const args = [
      "--bg", "--remote-control", a.name, "--model", model, "--effort", effort, "--permission-mode", "auto",
      // --add-dir and --mcp-config take lists, so a single-value flag ends them before the prompt.
      "--add-dir", home, "--mcp-config", f.mcp, "--append-system-prompt-file", f.prompt, "--settings", f.settings,
      ...(prompt ? ["--", prompt] : []),
    ];
    const out = await run(args, { env: env(), cwd: where });
    const id = /backgrounded\W+([0-9a-f]{6,})/.exec(out)?.[1];
    if (!id) throw fail(502, `${a.name} did not start: ${out.trim().split("\n")[0] || "no output"}`);
    const r = { id, agentId, automationId, cwd: where, account: acct.email, startedAt: new Date(now()).toISOString(), sessionId: null, url: null, state: "running" };
    cfg.runs.push(r);
    const mine = cfg.runs.filter((x) => x.agentId === agentId);
    const old = new Set(mine.filter((x) => x.state !== "running").slice(0, Math.max(0, mine.length - RUNS_PER_AGENT)));
    if (old.size) cfg.runs = cfg.runs.filter((x) => !old.has(x));
    save();
    return r;
  }

  let refreshing = null;
  // Reads every background session of the login once and updates the runs still marked running.
  function refresh() {
    refreshing ??= (async () => {
      const open = cfg.runs.filter((r) => r.state === "running");
      if (!open.length || !cfg.configDir) return;
      const list = JSON.parse(await run(["agents", "--json", "--all"], { env: env(), cwd: home }));
      for (const r of open) {
        const s = list.find((x) => x.id === r.id);
        r.sessionId ??= s?.sessionId ?? null;
        if (!r.url) r.url = /https:\/\/claude\.ai\/code\/session_\w+/.exec(await run(["logs", r.id], { env: env(), cwd: home }).catch(() => ""))?.[0] ?? null;
        // A remote-control session stays alive after its turn: the CLI reports it as working with status idle.
        r.state = !s || s.state === "stopped" || s.state === "failed" ? "ended"
          : s.state === "done" || s.status === "idle" ? "done"
          : s.state === "blocked" ? "blocked" : "running";
      }
      save();
    })().finally(() => { refreshing = null; });
    return refreshing;
  }

  const find = (id) => cfg.runs.find((r) => r.id === id) ?? (() => { throw fail(404, "No such cloud agent run."); })();
  const transcript = (r) => path.join(cfg.configDir, "projects", fs.realpathSync(r.cwd).replace(/[^A-Za-z0-9]/g, "-"), `${r.sessionId}.jsonl`);

  const api = {
    account,
    start,
    refresh,
    /** State of one run, with its last answer once the turn is done. */
    async poll(id) {
      await refresh();
      const r = find(id);
      return { state: r.state, url: r.url, sessionId: r.sessionId, text: r.state === "done" && r.sessionId ? await lastText(transcript(r)) : null };
    },
    /** Every run on record, newest last. */
    runs: () => cfg.runs.map((r) => ({ ...r })),
    /** The chat events (answer text and tool steps) a run's transcript holds so far. */
    events(id) {
      const r = find(id);
      if (!r.sessionId) return [];
      try { return transcriptEvents(transcript(r)); } catch { return []; }
    },
    async stop(id) {
      const r = find(id);
      await run(["stop", r.id], { env: env(), cwd: home });
      r.state = "ended";
      save();
    },
    list() {
      return {
        account: { ...account(), signedIn: login?.value ?? null }, environment: cfg.environment,
        agents: cfg.agents.map(({ soul, ...a }) => ({ ...a, lastRun: cfg.runs.filter((r) => r.agentId === a.id).at(-1) ?? null })),
      };
    },
    handle(req, res, url, { json, readBody }) {
      const m = /^\/api\/remote-agents(?:\/([^/]+)\/(start|stop))?$/.exec(url.pathname);
      if (!m) return false;
      const reply = (fn) => Promise.resolve().then(fn).then((v) => json(res, 200, v), (err) => json(res, err.status ?? 500, { error: err.message }));
      if (!m[1] && req.method === "GET") reply(async () => { await signedIn().catch(() => null); await refresh().catch(() => {}); return api.list(); });
      else if (m[2] === "start" && req.method === "POST") readBody(req, res, (b) => reply(() => start(m[1], { prompt: typeof b?.prompt === "string" && b.prompt.trim() ? b.prompt : undefined })));
      else if (m[2] === "stop" && req.method === "POST") reply(() => api.stop(m[1]).then(() => ({ ok: true })));
      else return false;
      return true;
    },
  };
  return api;
}
