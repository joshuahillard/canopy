import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import { spawn, execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildSpawnArgs, userMessage, parseLine } from "../claudeAdapter.mjs";
import { buildCodexArgs, createCodexParser } from "../codexAdapter.mjs";
import { buildCursorArgs, createCursorParser } from "../cursorAdapter.mjs";
import { buildAntigravityArgs, createAntigravityParser } from "../antigravityAdapter.mjs";

const MAX_EVENTS = 5000;
const MAX_INPUT = 4000;

// Keeps a tool's input small enough to store: whole when short, otherwise only its trimmed string fields.
const capInput = (input) => {
  if (!input || typeof input !== "object") return undefined;
  if (JSON.stringify(input).length <= MAX_INPUT) return input;
  return Object.fromEntries(Object.entries(input).filter(([, v]) => typeof v === "string").map(([k, v]) => [k, v.slice(0, 500)]));
};

function normalizeEvents(evs) {
  const out = [];
  for (const ev of evs) {
    switch (ev.type) {
      case "assistant_text": if (ev.text) out.push({ kind: "text", text: ev.text }); break;
      case "tool_use": { const input = capInput(ev.input); out.push({ kind: "tool", name: ev.name, ...(input && { input }) }); break; }
      case "result": out.push({ kind: "result", ...(ev.text ? { text: ev.text } : {}), ...(ev.isError && { isError: true }) }); break;
      case "error": out.push({ kind: "error", message: ev.message }); break;
    }
  }
  return out;
}

export const normalizeClaudeLine = (line) => normalizeEvents(parseLine(line));

export function createRunner({ env = process.env } = {}) {
  const agent = env.CANOPY_AGENT || "claude";
  const base = JSON.parse(env.CANOPY_AGENT_COMMAND || '["claude"]');
  const model = env.CANOPY_MODEL || undefined;
  const mode = env.CANOPY_PERMISSION_MODE || "bypassPermissions";
  const token = env.CANOPY_RUNNER_TOKEN_FILE ? fs.readFileSync(env.CANOPY_RUNNER_TOKEN_FILE, "utf8").trim() : "";
  const workspace = env.CANOPY_WORKSPACE || "/workspace";
  const repoUrl = env.CANOPY_REPO_URL || "";

  const events = [];
  const subs = new Set();
  let seq = 0;
  let cwd = workspace;
  let ready = null;
  let claude = null;
  let threadId;
  let chain = Promise.resolve();

  const emit = (ev) => {
    const rec = { seq: ++seq, ts: new Date().toISOString(), ...ev };
    events.push(rec);
    if (events.length > MAX_EVENTS) events.shift();
    for (const s of subs) s(rec);
  };
  const status = (s) => emit({ kind: "status", status: s });

  function prepare() {
    ready ??= new Promise((resolve) => {
      if (!repoUrl) return resolve();
      const dest = `${workspace}/repo`;
      execFile("git", ["clone", "--depth", "1", repoUrl, dest], { cwd: workspace }, (err, _o, stderr) => {
        if (err) emit({ kind: "error", message: `clone failed: ${String(stderr || err.message).trim()}` });
        else cwd = dest;
        resolve();
      });
    });
    return ready;
  }

  function lineReader(child, onLine) {
    let buf = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) { onLine(buf.slice(0, i)); buf = buf.slice(i + 1); }
    });
    child.stdout.on("end", () => buf.trim() && onLine(buf));
  }

  function startClaude() {
    const child = spawn(base[0], [...base.slice(1), ...buildSpawnArgs({ model, mode })], { cwd, stdio: ["pipe", "pipe", "pipe"] });
    claude = child;
    child.stderr.resume();
    child.stdin.on("error", () => {});
    lineReader(child, (line) => {
      for (const ev of normalizeClaudeLine(line)) {
        emit(ev);
        if (ev.kind === "result") status("idle");
      }
    });
    child.on("error", (e) => { emit({ kind: "error", message: String(e.message) }); claude = null; });
    child.on("close", (code) => { emit({ kind: "exit", code }); claude = null; });
  }

  function runTurn(text) {
    const parse = { codex: createCodexParser, antigravity: createAntigravityParser }[agent]?.({ model }) ?? createCursorParser({ model });
    const args = agent === "codex" ? buildCodexArgs({ model, mode, cwd, resume: threadId })
      : agent === "antigravity" ? buildAntigravityArgs({ model, mode, resume: threadId })
        : buildCursorArgs({ model, mode, cwd, resume: threadId });
    return new Promise((resolve) => {
      const child = spawn(base[0], [...base.slice(1), ...args], { cwd, stdio: ["pipe", "pipe", "pipe"] });
      child.stderr.resume();
      child.stdin.on("error", () => {});
      lineReader(child, (line) => {
        for (const ev of parse(line)) {
          if (ev.type === "init" && ev.claudeSessionId) threadId = ev.claudeSessionId;
          if (ev.type === "result" && ev.claudeSessionId) threadId = ev.claudeSessionId;
          for (const n of normalizeEvents([ev])) emit(n);
        }
      });
      child.on("error", (e) => { emit({ kind: "error", message: String(e.message) }); resolve(); });
      child.on("close", (code) => { emit({ kind: "exit", code }); status("idle"); resolve(); });
      child.stdin.end(text);
    });
  }

  async function prompt(text) {
    emit({ kind: "user", text });
    await prepare();
    status("running");
    if (agent === "claude") {
      if (!claude) startClaude();
      claude.stdin.write(JSON.stringify(userMessage(text)) + "\n");
    } else {
      chain = chain.then(() => runTurn(text));
    }
  }

  const authed = (req) => {
    const a = Buffer.from(String(req.headers.authorization || ""));
    const b = Buffer.from(`Bearer ${token}`);
    return token !== "" && a.length === b.length && crypto.timingSafeEqual(a, b);
  };

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://runner");
    if (req.method === "GET" && url.pathname === "/healthz") { res.writeHead(200); return res.end("ok"); }
    if (!authed(req)) { res.writeHead(401); return res.end(); }
    if (req.method === "POST" && url.pathname === "/prompt") {
      let body = "";
      req.setEncoding("utf8");
      req.on("data", (d) => { body += d; if (body.length > 1e6) req.destroy(); });
      req.on("end", () => {
        let text;
        try { text = JSON.parse(body).text; } catch {}
        if (typeof text !== "string" || !text) { res.writeHead(400); return res.end(); }
        res.writeHead(202);
        res.end();
        prompt(text).catch((e) => emit({ kind: "error", message: String(e.message) }));
      });
      return;
    }
    if (req.method === "GET" && url.pathname === "/events") {
      const after = Number(url.searchParams.get("after")) || 0;
      res.writeHead(200, { "content-type": "application/x-ndjson", "cache-control": "no-store" });
      const send = (ev) => res.write(JSON.stringify(ev) + "\n");
      for (const ev of events) if (ev.seq > after) send(ev);
      subs.add(send);
      res.on("close", () => subs.delete(send));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  return {
    server,
    events,
    async close() {
      if (claude) { const c = claude; const gone = new Promise((r) => c.once("close", r)); c.kill(); await gone; }
      for (const s of subs) subs.delete(s);
      server.closeAllConnections?.();
      return new Promise((r) => server.close(r));
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === fs.realpathSync(process.argv[1])) {
  const runner = createRunner();
  const port = Number(process.env.CANOPY_RUNNER_PORT) || 7070;
  runner.server.listen(port, () => console.log(`runner listening on ${port}`));
}
