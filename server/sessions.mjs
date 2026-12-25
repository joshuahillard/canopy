import { spawn, execFileSync } from "node:child_process";
import { platform, killTree } from "./platform.mjs";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  buildSpawnArgs, userMessage, controlRequest, controlResponse, permissionResult, parseLine, validModel, SESSION_MODES, engineOf, isObj,
} from "./claudeAdapter.mjs";
import { buildCodexArgs, codexCommand, codexConfig, createCodexParser, cliCommand } from "./codexAdapter.mjs";
import { buildCursorArgs, cursorCommand, createCursorParser } from "./cursorAdapter.mjs";
import { buildAntigravityArgs, antigravityCommand, createAntigravityParser } from "./antigravityAdapter.mjs";
import { accounts as sharedAccounts } from "./accounts.mjs";
import { sshCommand, SSH_OPTS } from "./handoff.mjs";
import { handoffBrief } from "./modelHandoff.mjs";
import { fail } from "./http.mjs";
import { LIVE, launch, checkTuning, defaultTitle } from "./sessionHelpers.mjs";
import { validId } from "./linearDrafts.mjs";
import { save, readLog, loadLog, metaPath, logPath } from "./sessionLog.mjs";
import { buildClaudeUserMessage, codexStdinPrompt, codexImagePaths, cursorStdinPrompt } from "./attachmentDelivery.mjs";

export function createSessionManager({ dir, command, env, engineCommands = {}, autoResume = true, machines = () => [], spawnFn = spawn, accounts = sharedAccounts(), connectorEnv = () => ({}), connectorEnvNames = () => [], attachments, onTurnEnd } = {}) {
  const cmd = command?.length ? command : cliCommand("claude");
  const sessions = new Map();
  // Exits of removed sessions, so shutdown still waits for their processes.
  const removing = new Set();
  let ctl = 0;
  const localHost = () => machines().find((m) => m.local)?.name ?? platform.machineName;
  const attachDirs = (s) => {
    if (hostOf(s) !== localHost() || !attachments?.chatDir) return [];
    // Created up front so a long-running Claude process can read attachments added after it started.
    const dir = attachments.chatDir(s.meta.id);
    try { fs.mkdirSync(dir, { recursive: true }); return [dir]; } catch { return []; }
  };
  const hostOf = (s) => s.meta.host ?? localHost();

  const normTurn = (t) => (typeof t === "string"
    ? { text: t, attachments: [], packed: null }
    : { text: t?.text ?? "", attachments: Array.isArray(t?.attachments) ? t.attachments : [], packed: t?.packed ?? null });
  const turnReady = (t) => !!normTurn(t).text.trim() || normTurn(t).attachments.length > 0;

  function acceptTurn(chatId, turn) {
    const t = normTurn(turn);
    if (t.packed) return t;
    const body = (t.text || "").trim();
    if (!body && !t.attachments.length) throw fail(400, "text is required");
    const packed = t.attachments.length && attachments ? attachments.packForSend(chatId, body, t.attachments) : { text: body, resolved: [], ids: [], pub: [] };
    return { ...t, text: body, packed };
  }

  function livePacked(s, packed, { quietAllMissing = false } = {}) {
    const resolved = [];
    const pub = [];
    const ids = [];
    for (const r of packed.resolved) {
      if (fs.existsSync(r.abs)) {
        resolved.push(r);
        pub.push({ id: r.id, name: r.name, mime: r.mime, size: r.size, kind: r.kind });
        ids.push(r.id);
      } else if (!quietAllMissing) emit(s, { type: "error", message: `Attachment ${r.name} is no longer available.` });
    }
    return { text: packed.text, resolved, ids, pub };
  }

  const withBrief = (s, text) => (s.meta.pendingBrief ? `${s.meta.pendingBrief}\n\n--- New message from the user ---\n\n${text}` : text);

  function prepareTurn(s, turn) {
    const t = turn.packed ? normTurn(turn) : acceptTurn(s.meta.id, turn);
    const hadFiles = (t.attachments?.length ?? 0) > 0 || (t.packed?.resolved?.length ?? 0) > 0;
    const quiet = hadFiles && !t.packed?.text?.trim();
    const packed = livePacked(s, t.packed, { quietAllMissing: quiet });
    if (!packed.text.trim() && !packed.resolved.length && hadFiles) {
      emit(s, { type: "error", message: "The attached files were removed before this message could be sent." });
      return null;
    }
    return { ...t, packed };
  }

  function continueQueue(s) {
    while (s.queue.length) {
      const next = s.queue.shift();
      const ready = prepareTurn(s, next);
      if (!ready) continue;
      if (turnEngine(s)) { runTurn(s, ready); return; }
      if (sendTurn(s, ready)) return;
    }
    setStatus(s, "idle", false);
  }

  function emit(s, event) {
    if (s.removed) return;
    const log = loadLog(dir, s);
    const full = { seq: ++s.seq, ts: new Date().toISOString(), ...event };
    log.push(full);
    s.meta.last = full.ts;
    if (onTurnEnd) {
      if (event.type === "tool_use" || event.type === "tool_result") (s.turnEvents ??= []).push(event);
      else if (event.type === "result") {
        const events = s.turnEvents ?? [];
        s.turnEvents = [];
        if (!event.isError) Promise.resolve().then(() => onTurnEnd({ sessionId: s.meta.id, events })).catch(() => {});
      }
    }
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(logPath(dir, s.meta.id), JSON.stringify(full) + "\n");
    } catch (err) {
      console.error(`canopy: could not write transcript for ${s.meta.id}: ${err.message}`);
    }
    for (const fn of [...s.subs]) {
      try { fn(full); } catch { /* subscriber failure is its own */ }
    }
  }

  function setStatus(s, status, busy = s.busy) {
    const changed = s.meta.status !== status || s.busy !== busy;
    s.meta.status = status;
    s.busy = busy;
    if (changed) emit(s, { type: "status", status, busy });
    save(dir, s);
  }

  function view(s) {
    return {
      ...s.meta,
      host: hostOf(s),
      busy: s.busy,
      queued: s.queue.length,
      pending: [...s.pending.values()],
      hasDraft: false,
    };
  }

  function write(s, obj) {
    const stdin = s.child?.stdin;
    if (!stdin || stdin.destroyed || !stdin.writable) return false;
    try { stdin.write(JSON.stringify(obj) + "\n"); return true; } catch { return false; }
  }

  function pidAlive(pid) {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try { process.kill(pid, 0); return true; } catch (err) { return err.code === "EPERM"; }
  }

  function alive(s) {
    return !!s.child && s.child.exitCode === null && s.child.signalCode === null;
  }

  // The model that actually answered, beside the one the chat asks for (an alias, a fallback or a switch can differ).
  function noteRan(s, model) {
    s.activeModel = model;
    if (s.meta.ranModel === model) return;
    s.meta.ranModel = model;
    save(dir, s);
  }

  function onLine(s, line) {
    for (const ev of parseLine(line)) {
      if (ev.type === "control_request") {
        write(s, controlResponse(ev.requestId, {}));
        continue;
      }
      if (ev.type === "context") { if (!ev.parentToolUseId) s.ctx = ev.tokens; continue; }
      if (ev.type === "model") { noteRan(s, ev.model); continue; }
      if (ev.type === "result") { ev.model ??= s.activeModel; ev.contextTokens = s.ctx ?? null; }
      emit(s, ev);
      if (ev.type === "init") {
        if (ev.model) noteRan(s, ev.model);
        if (ev.claudeSessionId) s.meta.claudeSessionId = ev.claudeSessionId;
        setStatus(s, s.busy ? "running" : "idle");
      } else if (ev.type === "message_start" && !s.busy && !s.stopping) {
        // A steered message the CLI runs after the turn ends starts a reply of its own.
        setStatus(s, "running", true);
      } else if (ev.type === "permission_request") {
        s.pending.set(ev.requestId, { requestId: ev.requestId, toolName: ev.toolName, input: ev.input, toolUseId: ev.toolUseId });
        setStatus(s, "waiting");
      } else if (ev.type === "permission_cancel") {
        s.pending.delete(ev.requestId);
        if (!s.pending.size) setStatus(s, "running");
      } else if (ev.type === "result") {
        if (ev.claudeSessionId) s.meta.claudeSessionId = ev.claudeSessionId;
        if (s.stopping) continue;
        setStatus(s, "idle", false);
        const next = s.queue.shift();
        if (next !== undefined) sendTurn(s, normTurn(next));
      }
    }
  }

  // The account's env, or null after reporting the error when the account is gone.
  function accountEnv(s) {
    try { return accounts.env(s.meta.account); }
    catch (err) { s.queue = []; emit(s, { type: "error", message: err.message }); setStatus(s, "error", false); return null; }
  }

  // Connector secrets never reach chats nobody watches or that skip approvals, even when the server's own env holds them.
  const noConnectors = (s) => Object.fromEntries([...Object.keys(connectorEnv(s.meta.device)), ...connectorEnvNames()].map((k) => [k, undefined]));
  const connectorEnvFor = (s) => (s.meta.unattended || s.meta.mode === "bypassPermissions" || s.meta.mode === "auto" ? noConnectors(s) : connectorEnv(s.meta.device));

  function spawnChild(s, resume) {
    const acctEnv = accountEnv(s);
    if (!acctEnv) return;
    // Connector secrets stay on this PC, never in an ssh process to another one.
    const childEnv = { ...process.env, ...env, ...(hostOf(s) === localHost() ? connectorEnvFor(s) : noConnectors(s)), ...acctEnv };
    delete childEnv.CLAUDECODE;
    s.stopping = false;
    s.restarting = false;
    s.spawnOptions = { model: s.meta.model, mode: s.meta.mode, effort: s.meta.effort, fast: s.meta.fast };
    s.activeModel = s.meta.model;
    s.pending.clear();
    s.stdoutBuf = "";
    s.stderrTail = "";
    let child;
    try {
      const args = buildSpawnArgs({ model: s.meta.model || undefined, mode: s.meta.mode, resume, effort: s.meta.effort, fast: s.meta.fast, addDirs: attachDirs(s) });
      const ssh = hostOf(s) === localHost() ? null : machines().find((m) => m.name === hostOf(s))?.ssh;
      if (hostOf(s) !== localHost() && !ssh) throw new Error(`${hostOf(s)} has no ssh target in Canopy's setup.`);
      child = ssh
        ? spawnFn("ssh", ["-T", ...SSH_OPTS, ssh, sshCommand(s.meta.cwd, ["claude", ...args])], { env: childEnv, stdio: "pipe", windowsHide: true, detached: !platform.win })
        : spawnFn(...launch(cmd, args, { cwd: s.meta.cwd, env: childEnv, stdio: "pipe", windowsHide: true, detached: !platform.win }));
    } catch (err) {
      s.queue = [];
      emit(s, { type: "error", message: String(err.message || err) });
      setStatus(s, "error", false);
      return;
    }
    s.child = child;
    s.meta.pid = child.pid;
    s.meta.pidAt = Date.now();
    save(dir, s);
    let finished = false;
    let done;
    s.exited = new Promise((r) => { done = r; });
    const finish = (code, signal) => {
      if (finished) return;
      finished = true;
      if (s.child !== child) { done(); return; }
      if (s.stdoutBuf.trim()) onLine(s, s.stdoutBuf);
      s.stdoutBuf = "";
      const restart = s.restarting && !child.stopped && !s.removed;
      if (code !== 0 && !child.stopped && !restart && s.stderrTail) emit(s, { type: "error", message: s.stderrTail });
      s.pending.clear();
      s.child = null;
      delete s.meta.pid;
      s.restarting = false;
      if (restart) {
        done();
        if (!s.meta.claudeSessionId) {
          s.meta.note = "started a new conversation after settings change because no Claude session ID was available";
          save(dir, s);
        }
        spawnChild(s, s.meta.claudeSessionId);
        const next = s.queue.shift();
        if (next !== undefined && alive(s)) sendTurn(s, normTurn(next));
        return;
      }
      emit(s, { type: "end", code, signal });
      // Messages sent while a stopped or input-closed process was still exiting run on a fresh one.
      const carried = (child.stopped || child.inputClosed) && !s.removed ? s.queue : [];
      const after = s.meta.claudeSessionId || s.meta.pendingBrief ? carried : [];
      if (carried.length > after.length) emit(s, { type: "error", message: "The chat ended before your queued message could be sent." });
      s.queue = [];
      setStatus(s, child.stopped || code === 0 ? "stopped" : "error", false);
      done();
      if (after.length) {
        spawnChild(s, s.meta.claudeSessionId || undefined);
        s.queue = after.slice(1);
        if (alive(s)) sendTurn(s, normTurn(after[0]));
      }
    };
    child.stdin.on("error", () => {});
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      if (s.child !== child) return;
      s.stdoutBuf += chunk;
      let i;
      while ((i = s.stdoutBuf.indexOf("\n")) >= 0) {
        const line = s.stdoutBuf.slice(0, i);
        s.stdoutBuf = s.stdoutBuf.slice(i + 1);
        onLine(s, line);
      }
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => { s.stderrTail = (s.stderrTail + chunk).slice(-4096); });
    child.on("error", (err) => {
      emit(s, { type: "error", message: String(err.message || err) });
      finish(null, null);
    });
    child.on("close", (code, signal) => finish(code, signal));
    write(s, controlRequest("init-1", { subtype: "initialize" }));
  }

  function sendTurn(s, turn) {
    const t = turn.packed ? normTurn(turn) : acceptTurn(s.meta.id, turn);
    if (["model", "mode", "effort", "fast"].some((k) => s.spawnOptions[k] !== s.meta[k])) {
      s.queue.unshift(t);
      s.restarting = true;
      setStatus(s, "starting", true);
      endInput(s);
      return;
    }
    const ready = prepareTurn(s, t);
    if (!ready) { continueQueue(s); return false; }
    const { packed } = ready;
    const msg = buildClaudeUserMessage(withBrief(s, ready.text), packed.resolved);
    if (!write(s, msg)) {
      s.child.inputClosed = true;
      s.queue.unshift(t);
      emit(s, { type: "queued", text: packed.text, attachments: packed.pub });
      save(dir, s);
      return true;
    }
    if (packed.ids.length && attachments) attachments.markUsed(s.meta.id, packed.ids);
    delete s.meta.pendingBrief;
    emit(s, { type: "user", text: packed.text, attachments: packed.pub });
    setStatus(s, s.meta.status === "starting" ? "starting" : "running", true);
  }

  const ENGINES = {
    codex: { command: codexCommand, parser: createCodexParser },
    cursor: { command: cursorCommand, parser: createCursorParser },
    antigravity: { command: antigravityCommand, parser: createAntigravityParser },
  };

  const turnEngine = (s) => engineOf(s.meta.model) !== "claude";

  // Codex, Cursor and Antigravity run one process per turn and resume by the id their first turn reports.
  function runTurn(s, turn) {
    const t = turn.packed ? normTurn(turn) : acceptTurn(s.meta.id, turn);
    const ready = prepareTurn(s, t);
    if (!ready) { continueQueue(s); return; }
    const { packed } = ready;
    const engine = engineOf(s.meta.model);
    const eng = ENGINES[engine] ?? ENGINES.cursor;
    const { model, mode, cwd } = s.meta;
    const resume = s.meta.claudeSessionId || undefined;
    const base = engineCommands[engine] ?? eng.command();
    const sent = withBrief(s, t.text);
    const prompt = (engine === "codex" ? codexStdinPrompt : cursorStdinPrompt)(sent, packed.resolved);
    const acctEnv = accountEnv(s);
    if (!acctEnv) return;
    const childEnv = { ...process.env, ...env, ...connectorEnvFor(s), ...acctEnv };
    // A resumed turn keeps the writable roots of the config.toml the CLI will load, which follows the account's CODEX_HOME.
    const args = engine === "codex"
      ? buildCodexArgs({ model, mode, cwd, resume, images: codexImagePaths(packed.resolved), addDirs: attachDirs(s), config: resume ? codexConfig(childEnv) : {} })
      : engine === "antigravity"
        ? buildAntigravityArgs({ model, mode, resume, addDirs: attachDirs(s) })
        : buildCursorArgs({ model, mode, cwd, resume, prompt });
    const parse = eng.parser({ model });
    delete childEnv.CLAUDECODE;
    if (engine === "cursor") { delete childEnv.MSYSTEM; delete childEnv.SHELL; }
    s.stopping = false;
    s.stderrTail = "";
    if (packed.ids.length && attachments) attachments.markUsed(s.meta.id, packed.ids);
    delete s.meta.pendingBrief;
    emit(s, { type: "user", text: packed.text, attachments: packed.pub });
    setStatus(s, "running", true);
    const t0 = Date.now();
    let child;
    try {
      child = spawn(...launch(base, args, { cwd, env: childEnv, stdio: "pipe", windowsHide: true, detached: !platform.win }));
    } catch (err) {
      s.queue = [];
      emit(s, { type: "error", message: String(err.message || err) });
      setStatus(s, "error", false);
      return;
    }
    s.child = child;
    s.meta.pid = child.pid;
    s.meta.pidAt = Date.now();
    save(dir, s);
    let buf = "";
    let sawResult = false;
    let finished = false;
    let done;
    s.exited = new Promise((r) => { done = r; });
    const handle = (line) => {
      if (s.child !== child) return;
      for (const ev of parse(line)) {
        if (ev.type === "result") { sawResult = true; ev.durationMs ??= Date.now() - t0; }
        if (ev.type === "init" && ev.claudeSessionId) s.meta.claudeSessionId = ev.claudeSessionId;
        if (ev.type === "result" && ev.claudeSessionId) s.meta.claudeSessionId = ev.claudeSessionId;
        emit(s, ev);
      }
    };
    const finish = (code, signal) => {
      if (finished) return;
      finished = true;
      if (s.child !== child) { done(); return; }
      if (buf.trim()) handle(buf);
      buf = "";
      for (const ev of parse.flush?.() ?? []) emit(s, ev);
      s.child = null;
      delete s.meta.pid;
      if (child.stopped || s.removed) {
        emit(s, { type: "end", code, signal });
        if (s.removed) s.queue = [];
        setStatus(s, "stopped", false);
        // halt() emptied the queue, so what is here was sent after Stop and waited for this child to close.
        const next = s.queue.shift();
        if (next !== undefined) runTurn(s, normTurn(next));
      } else if (!sawResult) {
        emit(s, { type: "error", message: s.stderrTail || `${engine} exited with code ${code}` });
        s.queue = [];
        setStatus(s, "error", false);
      } else {
        setStatus(s, "idle", false);
        const next = s.queue.shift();
        if (next !== undefined) runTurn(s, normTurn(next));
      }
      done();
    };
    child.stdin.on("error", () => {});
    child.stdin.end(prompt);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        handle(line);
      }
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk) => { s.stderrTail = (s.stderrTail + chunk).slice(-4096); });
    child.on("error", (err) => { emit(s, { type: "error", message: String(err.message || err) }); finish(null, null); });
    child.on("close", (code, signal) => finish(code, signal));
  }

  function need(id) {
    const s = sessions.get(id);
    if (!s) throw fail(404, "unknown session");
    return s;
  }

  function endInput(s, force = false) {
    const child = s.child;
    try { child.stdin.end(); } catch { /* already closed */ }
    if (force) { killTree(child); return; }
    const timer = setTimeout(() => { if (child.exitCode === null && child.signalCode === null) killTree(child); }, 1500);
    s.exited.then(() => clearTimeout(timer));
  }

  function halt(s, force) {
    s.queue = [];
    s.pending.clear();
    s.stopping = true;
    s.restarting = false;
    if (!alive(s)) return;
    s.child.stopped = true;
    if (turnEngine(s)) { killTree(s.child); return; }
    write(s, controlRequest(`stop-${++ctl}`, { subtype: "interrupt" }));
    endInput(s, force);
  }

  // The OS reuses pids, so a saved pid is still ours only if that process started when we spawned it. null: cannot tell.
  function startedAt(meta) {
    if (!meta.pidAt) return null;
    try {
      const out = platform.win
        ? execFileSync("powershell", ["-NoProfile", "-Command", `(Get-Process -Id ${meta.pid}).StartTime.ToUniversalTime().ToString('o')`], { encoding: "utf8", timeout: 5000, windowsHide: true })
        : execFileSync("ps", ["-o", "lstart=", "-p", String(meta.pid)], { encoding: "utf8", timeout: 2000, env: { ...process.env, LC_ALL: "C" } });
      const at = Date.parse(out.trim());
      return Number.isNaN(at) ? null : Math.abs(at - meta.pidAt) < 5000;
    } catch { return null; }
  }

  // A child from before a restart is not ours to attach to. End it when it is provably ours, otherwise wait for it to
  // exit, then resume with what was sent meanwhile.
  function waitForOrphan(s, turn, kill) {
    let t;
    try {
      t = acceptTurn(s.meta.id, turn);
      s.queue.push(t);
      emit(s, { type: "queued", text: t.packed.text, attachments: t.packed.pub });
    } catch {
      t = normTurn(turn);
      s.queue.push(t);
      emit(s, { type: "queued", text: t.text, attachments: [] });
    }
    save(dir, s);
    if (s.reaping) return { queued: true };
    s.reaping = true;
    const pid = s.meta.pid;
    if (kill) killTree({ pid, kill: () => { try { process.kill(pid, "SIGTERM"); } catch { /* already gone */ } } });
    const end = Date.now() + 10_000;
    const poll = setInterval(() => {
      if (pidAlive(s.meta.pid) && Date.now() < end) return;
      clearInterval(poll);
      s.reaping = false;
      if (s.removed) return;
      if (pidAlive(s.meta.pid)) {
        s.meta.note = kill ? "The earlier process would not stop; try again." : "The earlier process is still running; try again when it stops.";
        save(dir, s);
        return;
      }
      delete s.meta.pid;
      const queued = s.queue;
      s.queue = [];
      for (const [i, t] of queued.entries()) {
        try { const q = normTurn(t); api.send(s.meta.id, q.text, { attachments: q.attachments }); } catch {
          s.queue.push(...queued.slice(i));
          s.meta.note = "Could not resume after the earlier process stopped.";
          save(dir, s);
          return;
        }
      }
    }, 100);
    poll.unref();
    return { queued: true };
  }

  function newState(meta) {
    return { meta, child: null, busy: false, queue: [], pending: new Map(), subs: new Set(), log: null, seq: 0, stopping: false, restarting: false, spawnOptions: null, activeModel: null, exited: Promise.resolve() };
  }

  const resumes = [];
  for (const file of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    if (!file.endsWith(".json")) continue;
    let meta;
    try { meta = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")); } catch { continue; }
    if (!meta?.id) continue;
    const orphan = pidAlive(meta.pid);
    if (!orphan) delete meta.pid;
    const queued = Array.isArray(meta.queue) ? meta.queue.map(normTurn).filter(turnReady) : [];
    delete meta.queue;
    const s = newState(meta);
    sessions.set(meta.id, s);
    if (LIVE.has(meta.status)) {
      const midTurn = ["starting", "running", "waiting"].includes(meta.status) || queued.length > 0;
      meta.status = "stopped";
      // The transcript still ends with the old busy status; a client replaying it would wait forever.
      const last = meta.last;
      emit(s, { type: "status", status: "stopped", busy: false });
      meta.last = last;
      if (!meta.claudeSessionId) meta.note = "Canopy closed before this chat started; it cannot be resumed.";
      else if (orphan && midTurn) { meta.note = "Still running from before Canopy restarted; resumes on your next message."; s.queue = queued; }
      else if (!midTurn) meta.note = "Resumes on your next message.";
      else if (!autoResume) { meta.note = "Canopy was closed during this turn."; s.queue = queued; }
      else {
        meta.note = "Canopy was closed during this turn; resumed.";
        resumes.push([s, queued]);
      }
      save(dir, s);
    }
  }

  setImmediate(() => {
    for (const [s, queued] of resumes) {
      if (s.removed || alive(s)) continue;
      try {
        api.send(s.meta.id, "Canopy closed while you were working. Continue where you left off.");
        for (const t of queued) { const q = normTurn(t); api.send(s.meta.id, q.text, { attachments: q.attachments }); }
      } catch (err) {
        s.meta.note = "Canopy was closed during this turn; could not resume.";
        setStatus(s, "stopped", false);
        continue;
      }
      s.meta.note = "Canopy was closed during this turn; resumed.";
      save(dir, s);
    }
  });

  function checkAccount(account, model) {
    if (account != null && (typeof account !== "string" || accounts.connectorOf(account) !== engineOf(model))) throw fail(400, "account belongs to another engine");
  }

  const api = {
    create({ cwd, model, mode = "default", effort, fast, prompt, attachments: attachmentIds, title, host, account, device = "local", unattended = false } = {}) {
      const remote = host !== undefined && host !== localHost();
      checkAccount(account, model);
      if (remote && account != null && account !== engineOf(model)) throw fail(409, "Other accounts only run on this machine yet.");
      if (host !== undefined && !machines().some((m) => m.name === host)) throw fail(400, "host must be a configured machine");
      if (remote && engineOf(model) !== "claude") throw fail(409, "Only Claude chats can run on another machine yet.");
      if (typeof cwd !== "string" || !cwd || (remote ? /["\r\n`$%^&|<>]/.test(cwd) : !fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory())) throw fail(400, "cwd must be an existing directory");
      const attIds = Array.isArray(attachmentIds) ? attachmentIds : [];
      if (typeof prompt !== "string") throw fail(400, "prompt is required");
      if (!prompt.trim() && !attIds.length) throw fail(400, "prompt is required");
      if (model !== undefined && !validModel(model)) throw fail(400, "invalid model");
      if (!SESSION_MODES.includes(mode)) throw fail(400, "invalid mode");
      checkTuning({ effort, fast });
      const now = new Date().toISOString();
      const id = randomUUID();
      if (attIds.length && attachments) attachments.moveStagingToChat(attIds, id);
      const s = newState({
        id, host: host ?? localHost(), cwd, model: model || null, mode, effort: effort || null, fast: !!fast, account: account ?? null, device, ...(unattended && { unattended: true }),
        title: (typeof title === "string" && title.trim()) || defaultTitle(prompt.trim() || "Attached files"),
        claudeSessionId: null, status: "starting", created: now, last: now, archived: false, note: null,
      });
      sessions.set(s.meta.id, s);
      s.log = [];
      save(dir, s);
      let turn;
      try { turn = acceptTurn(s.meta.id, { text: prompt, attachments: attIds }); }
      catch (err) {
        sessions.delete(s.meta.id);
        fs.rmSync(metaPath(dir, s.meta.id), { force: true });
        if (attachments) attachments.deleteChatFolder(s.meta.id);
        throw err;
      }
      if (turnEngine(s)) { runTurn(s, turn); return view(s); }
      spawnChild(s);
      if (alive(s)) sendTurn(s, turn);
      return view(s);
    },

    /** Hands a chat to another model or account in place: same chat, a handoff row in the log, the brief rides on the next message. */
    transfer(id, { model, account } = {}) {
      const s = need(id);
      if (hostOf(s) !== localHost()) throw fail(409, "Only chats on this machine can move to another model yet.");
      if (s.busy || s.restarting) throw fail(409, "Finish or stop the current turn before handing this chat off.");
      if (model !== undefined && !validModel(model)) throw fail(400, "invalid model");
      checkAccount(account, model);
      const was = { model: s.meta.model || "Claude", account: s.meta.account };
      const brief = handoffBrief(s.meta, loadLog(dir, s), was.model);
      this.stop(id);
      Object.assign(s.meta, { model: model || null, account: account || undefined, claudeSessionId: null, pendingBrief: brief, note: null });
      emit(s, { type: "handoff", from: was, to: { model: s.meta.model || "Claude", account: s.meta.account }, brief });
      save(dir, s);
      return view(s);
    },

    send(id, text, { steer, attachments: attachmentIds } = {}) {
      const s = need(id);
      const turn = acceptTurn(s.meta.id, { text: typeof text === "string" ? text : "", attachments: attachmentIds });
      // Claude takes a message mid-turn on stdin; Codex and Cursor run one process per turn, so they queue it.
      if (steer && s.busy && !turnEngine(s) && !s.restarting && alive(s) && !s.child.stopped && !s.child.inputClosed) {
        const ready = prepareTurn(s, turn);
        if (!ready) return { queued: false, steered: false };
        if (write(s, buildClaudeUserMessage(ready.text, ready.packed.resolved))) {
          if (ready.packed.ids.length && attachments) attachments.markUsed(s.meta.id, ready.packed.ids);
          emit(s, { type: "user", text: ready.packed.text, attachments: ready.packed.pub });
          return { queued: false, steered: true };
        }
      }
      if (!s.child && pidAlive(s.meta.pid)) {
        const ours = s.reaping || startedAt(s.meta);
        if (ours !== false) return waitForOrphan(s, turn, ours);
        delete s.meta.pid;
      }
      const queueEv = (t) => { const p = t.packed ?? acceptTurn(s.meta.id, t).packed; emit(s, { type: "queued", text: p.text, attachments: p.pub }); };
      if (s.busy || s.restarting || (turnEngine(s) ? alive(s) : alive(s) && (s.child.stopped || s.child.inputClosed))) {
        s.queue.push(turn);
        queueEv(turn);
        save(dir, s);
        return { queued: true };
      }
      if (turnEngine(s)) {
        if (s.busy) {
          s.queue.push(turn);
          queueEv(turn);
          save(dir, s);
          return { queued: true };
        }
        s.meta.note = null;
        runTurn(s, turn);
        return { queued: false };
      }
      if (!alive(s)) {
        if (!s.meta.claudeSessionId && !s.meta.pendingBrief) throw fail(409, "session has ended and cannot be resumed");
        s.meta.note = null;
        setStatus(s, "starting", false);
        spawnChild(s, s.meta.claudeSessionId || undefined);
        if (!alive(s)) throw fail(409, "session could not be restarted");
        if (s.queue.length) {
          s.queue.push(turn);
          queueEv(turn);
          sendTurn(s, s.queue.shift());
          return { queued: true };
        }
        return { queued: !!sendTurn(s, turn) };
      }
      return { queued: !!sendTurn(s, turn) };
    },

    permission(id, requestId, allow, message, input) {
      const s = need(id);
      const p = s.pending.get(requestId);
      if (!p) throw fail(404, "unknown permission request");
      // Only a question takes the user's answers back as input; every other tool keeps what the agent asked for.
      const edited = p.toolName === "AskUserQuestion" && isObj(input) ? input : p.input;
      write(s, controlResponse(requestId, permissionResult(!!allow, edited, message)));
      s.pending.delete(requestId);
      emit(s, { type: "permission_response", requestId, allow: !!allow });
      if (!s.pending.size) setStatus(s, "running");
    },

    stop(id) {
      const s = need(id);
      if (alive(s) || LIVE.has(s.meta.status)) {
        halt(s, false);
        setStatus(s, "stopped", false);
      }
      return view(s);
    },

    /** Moves a chat to another machine: stops it and points it at the same conversation there. Resumes on the next send. */
    move(id, { host, cwd, note }) {
      const s = need(id);
      this.stop(id);
      Object.assign(s.meta, { host, cwd, note });
      save(dir, s);
      return view(s);
    },

    /** Starts tracking a conversation that ran outside Canopy, idle, on `host`. */
    adopt({ host, cwd, claudeSessionId, title, note }) {
      const now = new Date().toISOString();
      const s = newState({
        id: randomUUID(), host, cwd, model: null, mode: "default", title: title || "Chat",
        claudeSessionId, status: "idle", created: now, last: now, archived: false, note,
      });
      sessions.set(s.meta.id, s);
      s.log = [];
      save(dir, s);
      return view(s);
    },

    archive(id) {
      const s = need(id);
      this.stop(id);
      s.meta.archived = true;
      save(dir, s);
      return view(s);
    },

    unarchive(id) {
      const s = need(id);
      s.meta.archived = false;
      save(dir, s);
      return view(s);
    },

    remove(id) {
      const s = need(id);
      halt(s, true);
      s.removed = true;
      sessions.delete(id);
      removing.add(s.exited);
      s.exited.then(() => removing.delete(s.exited));
      if (attachments) attachments.deleteChatFolder(id);
      fs.rmSync(metaPath(dir, id), { force: true });
      fs.rmSync(logPath(dir, id), { force: true });
    },

    update(id, patch) {
      const s = need(id);
      if (Object.keys(patch).some((key) => !["title", "model", "mode", "effort", "fast", "linearIssue"].includes(key))) throw fail(400, "unknown session field");
      if (Object.hasOwn(patch, "model") && !validModel(patch.model)) throw fail(400, "invalid model");
      if (Object.hasOwn(patch, "model") && engineOf(patch.model) !== engineOf(s.meta.model)) throw fail(400, "model belongs to another engine");
      if (Object.hasOwn(patch, "mode") && !SESSION_MODES.includes(patch.mode)) throw fail(400, "invalid mode");
      checkTuning(patch);
      if (Object.hasOwn(patch, "linearIssue") && patch.linearIssue !== null && !validId(patch.linearIssue?.id)) throw fail(400, "invalid linear issue");
      if (Object.hasOwn(patch, "title") && (typeof patch.title !== "string" || !patch.title.trim())) throw fail(400, "title is required");
      if (Object.hasOwn(patch, "model")) s.meta.model = patch.model;
      if (Object.hasOwn(patch, "mode")) s.meta.mode = patch.mode;
      if (Object.hasOwn(patch, "effort")) s.meta.effort = patch.effort || null;
      if (Object.hasOwn(patch, "fast")) s.meta.fast = !!patch.fast;
      if (Object.hasOwn(patch, "linearIssue")) {
        const i = patch.linearIssue;
        if (i) s.meta.linearIssue = { id: i.id, identifier: String(i.identifier ?? "").slice(0, 40), title: String(i.title ?? "").slice(0, 300), url: String(i.url ?? "").slice(0, 500) };
        else delete s.meta.linearIssue;
      }
      if (Object.hasOwn(patch, "title")) {
        s.meta.title = patch.title.trim();
        s.meta.renamed = true;
        emit(s, { type: "title", title: s.meta.title });
      }
      save(dir, s);
      return view(s);
    },

    list() {
      return [...sessions.values()].map(view).sort((a, b) => (a.last < b.last ? 1 : a.last > b.last ? -1 : 0));
    },

    get(id, tail = Infinity) {
      const s = need(id);
      return { session: view(s), transcript: tail > 0 ? loadLog(dir, s).slice(-tail) : [] };
    },

    /** The session record without its transcript. */
    info: (id) => view(need(id)),

    /** A copy of the transcript; one not open yet is read from disk and not kept in memory. */
    transcript(id) {
      const s = need(id);
      return s.log ? [...s.log] : readLog(dir, s.meta.id).log;
    },

    has: (id) => sessions.has(id),

    subscribe(id, fn) {
      const s = need(id);
      s.subs.add(fn);
      return () => s.subs.delete(fn);
    },

    shutdown() {
      const waits = [...removing];
      for (const s of sessions.values()) {
        s.stopping = true;
        s.restarting = false;
        s.queue = [];
        if (!s.child) continue;
        waits.push(s.exited);
        if (alive(s)) { s.child.stopped = true; killTree(s.child); }
      }
      let timer;
      const cap = new Promise((r) => { timer = setTimeout(r, 5000); timer.unref?.(); });
      return Promise.race([Promise.all(waits), cap]).then(() => { clearTimeout(timer); });
    },
  };
  return api;
}
